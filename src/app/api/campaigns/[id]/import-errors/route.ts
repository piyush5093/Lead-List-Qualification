import { NextRequest, NextResponse } from "next/server";
import { asc, eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/db";
import {
  getCampaignSummaryById,
  jsonError,
  validateCampaignId,
} from "@/lib/api-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const { id: rawId } = await context.params;
    const id = validateCampaignId(rawId);
    if (!id) return jsonError("Invalid campaign ID", 400);

    const campaign = await getCampaignSummaryById(id);
    if (!campaign) return jsonError("Campaign not found", 404);

    const sp = request.nextUrl.searchParams;
    const page = Math.max(1, Number.parseInt(sp.get("page") ?? "1", 10) || 1);
    const pageSize = Math.min(
      200,
      Math.max(1, Number.parseInt(sp.get("pageSize") ?? "50", 10) || 50),
    );
    const offset = (page - 1) * pageSize;

    const db = getDb();
    const [errors, countRes] = await Promise.all([
      db
        .select({
          id: schema.importErrors.id,
          rowNumber: schema.importErrors.rowNumber,
          message: schema.importErrors.message,
          rawSnippet: schema.importErrors.rawSnippet,
          createdAt: schema.importErrors.createdAt,
        })
        .from(schema.importErrors)
        .where(eq(schema.importErrors.campaignId, id))
        .orderBy(asc(schema.importErrors.rowNumber), asc(schema.importErrors.id))
        .limit(pageSize)
        .offset(offset),
      db.execute(sql`
        SELECT count(*)::int AS total FROM import_errors WHERE campaign_id = ${id}
      `),
    ]);

    const total = Number(
      (countRes.rows[0] as { total?: number } | undefined)?.total ?? 0,
    );

    return NextResponse.json({ errors, total, page, pageSize });
  } catch (err) {
    console.error("GET /api/campaigns/:id/import-errors error:", err);
    return jsonError("Failed to fetch import errors", 500);
  }
}
