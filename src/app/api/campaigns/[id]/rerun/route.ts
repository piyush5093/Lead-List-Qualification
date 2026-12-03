import { NextRequest, NextResponse } from "next/server";
import { eq, sql } from "drizzle-orm";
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

    if (!campaign.companyFitPrompt?.trim() || !campaign.titleFitPrompt?.trim()) {
      return jsonError("Both company-fit and title-fit prompts must exist before re-running", 400);
    }

    const db = getDb();

    await Promise.all([
      db.delete(schema.companyScores).where(eq(schema.companyScores.campaignId, id)),
      db.delete(schema.titleScores).where(eq(schema.titleScores.campaignId, id)),
    ]);

    // Reset post-cleaning leads back to 'cleaned' while preserving preprocessing drops
    await db.execute(sql`
      UPDATE leads
      SET
        status = 'cleaned',
        company_fit = NULL,
        company_fit_reason = NULL,
        matched_segment = NULL,
        title_fit = NULL,
        title_fit_reason = NULL,
        first_name_clean = NULL,
        last_name_clean = NULL,
        company_name_clean = NULL,
        drop_reason = NULL
      WHERE campaign_id = ${id}
        AND status NOT IN (
          'imported',
          'dropped_blank_email',
          'dropped_malformed_email',
          'dropped_duplicate_email'
        )
    `);

    await db
      .update(schema.campaigns)
      .set({
        status: "processing",
        stage: "company_fit",
        promptsStale: false,
        stats: null,
        stageDone: 0,
        stageTotal: 0,
        finalizeCursorId: 0,
        pauseRequested: false,
        leaseOwner: null,
        leaseExpiresAt: null,
        errorMessage: null,
        completedAt: null,
        updatedAt: new Date(),
      })
      .where(eq(schema.campaigns.id, id));

    const updated = await getCampaignSummaryById(id);
    return NextResponse.json({ campaign: updated });
  } catch (err) {
    console.error("POST /api/campaigns/:id/rerun error:", err);
    return jsonError("Failed to re-run campaign scoring", 500);
  }
}
