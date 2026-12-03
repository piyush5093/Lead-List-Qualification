import { NextRequest, NextResponse } from "next/server";
import { and, eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/db";
import {
  getCampaignSummaryById,
  jsonError,
  validateCampaignId,
} from "@/lib/api-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(_request: NextRequest, context: RouteContext) {
  try {
    const { id: rawId } = await context.params;
    const id = validateCampaignId(rawId);
    if (!id) return jsonError("Invalid campaign ID", 400);

    const campaign = await getCampaignSummaryById(id);
    if (!campaign) return jsonError("Campaign not found", 404);

    if (campaign.status === "completed") {
      return jsonError("Campaign is already completed", 400);
    }

    const db = getDb();

    await Promise.all([
      db
        .update(schema.companyScores)
        .set({ status: "pending", error: null, updatedAt: new Date() })
        .where(
          and(
            eq(schema.companyScores.campaignId, id),
            eq(schema.companyScores.status, "error"),
          ),
        ),
      db
        .update(schema.titleScores)
        .set({ status: "pending", error: null, updatedAt: new Date() })
        .where(
          and(
            eq(schema.titleScores.campaignId, id),
            eq(schema.titleScores.status, "error"),
          ),
        ),
    ]);

    const remainingErrorsRes = await db.execute(sql`
      SELECT
        (SELECT count(*)::int FROM company_scores WHERE campaign_id = ${id} AND status = 'pending') AS pending_companies,
        (SELECT count(*)::int FROM title_scores WHERE campaign_id = ${id} AND status = 'pending') AS pending_titles
    `);
    const counts = (remainingErrorsRes.rows[0] ?? {}) as {
      pending_companies?: number;
      pending_titles?: number;
    };

    await db
      .update(schema.campaigns)
      .set({
        status: "processing",
        pauseRequested: false,
        leaseOwner: null,
        leaseExpiresAt: null,
        errorMessage: null,
        updatedAt: new Date(),
      })
      .where(eq(schema.campaigns.id, id));

    const updated = await getCampaignSummaryById(id);
    return NextResponse.json({
      campaign: updated,
      requeuedCompanies: Number(counts.pending_companies ?? 0),
      requeuedTitles: Number(counts.pending_titles ?? 0),
    });
  } catch (err) {
    console.error("POST /api/campaigns/:id/retry-failed error:", err);
    return jsonError("Failed to retry failed scoring items", 500);
  }
}
