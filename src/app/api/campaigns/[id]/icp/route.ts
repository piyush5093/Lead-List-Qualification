import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import {
  getCampaignSummaryById,
  jsonError,
  validateCampaignId,
} from "@/lib/api-helpers";
import { extractPdfText } from "@/lib/pdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_PDF_BYTES = 4 * 1024 * 1024; // 4 MB serverless limit

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { id: rawId } = await context.params;
    const id = validateCampaignId(rawId);
    if (!id) return jsonError("Invalid campaign ID", 400);

    const campaign = await getCampaignSummaryById(id);
    if (!campaign) return jsonError("Campaign not found", 404);

    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return jsonError("Missing PDF file field 'file'", 400);
    }

    const isPdfMime =
      file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    if (!isPdfMime) {
      return jsonError("Only PDF files (application/pdf) are accepted for ICP upload", 400);
    }

    if (file.size <= 0) {
      return jsonError("Uploaded PDF file is empty", 400);
    }

    if (file.size > MAX_PDF_BYTES) {
      return jsonError("ICP PDF exceeds the 4 MB upload limit", 400);
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    let extracted: { text: string; totalPages: number };
    try {
      extracted = await extractPdfText(buffer);
    } catch (err) {
      return jsonError(
        `Failed to parse PDF document: ${(err as Error).message}`,
        400,
      );
    }

    if (!extracted.text || extracted.text.trim().length < 20) {
      return jsonError(
        "No readable text was found in the ICP PDF. Please upload a text-based PDF rather than a scanned image.",
        400,
      );
    }

    const db = getDb();
    await db
      .update(schema.campaigns)
      .set({
        icpFilename: file.name,
        icpSize: file.size,
        icpMime: "application/pdf",
        icpBytes: buffer,
        icpText: extracted.text,
        updatedAt: new Date(),
      })
      .where(eq(schema.campaigns.id, id));

    return NextResponse.json({
      icpFilename: file.name,
      icpSize: file.size,
      totalPages: extracted.totalPages,
      textLength: extracted.text.length,
    });
  } catch (err) {
    console.error("POST /api/campaigns/:id/icp error:", err);
    return jsonError("Failed to process ICP PDF upload", 500);
  }
}
