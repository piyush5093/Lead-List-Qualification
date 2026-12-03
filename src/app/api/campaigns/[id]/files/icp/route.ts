import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { jsonError, validateCampaignId } from "@/lib/api-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { id: rawId } = await context.params;
    const id = validateCampaignId(rawId);
    if (!id) return jsonError("Invalid campaign ID", 400);

    const db = getDb();
    const rows = await db
      .select({
        icpFilename: schema.campaigns.icpFilename,
        icpMime: schema.campaigns.icpMime,
        icpBytes: schema.campaigns.icpBytes,
      })
      .from(schema.campaigns)
      .where(eq(schema.campaigns.id, id))
      .limit(1);

    const record = rows[0];
    if (!record || !record.icpBytes) {
      return jsonError("ICP PDF not found for this campaign", 404);
    }

    const filename = (record.icpFilename ?? "icp.pdf").replace(/"/g, "");
    const bytes = new Uint8Array(record.icpBytes);

    return new NextResponse(bytes, {
      status: 200,
      headers: {
        "Content-Type": record.icpMime ?? "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": String(bytes.byteLength),
      },
    });
  } catch (err) {
    console.error("GET /api/campaigns/:id/files/icp error:", err);
    return jsonError("Failed to download ICP PDF", 500);
  }
}
