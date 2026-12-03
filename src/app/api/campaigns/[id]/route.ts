import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import {
  getCampaignSummaryById,
  jsonError,
  validateCampaignId,
} from "@/lib/api-helpers";
import { computeCampaignStats, computeWeightedProgress } from "@/lib/campaigns/stats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { id: rawId } = await context.params;
    const id = validateCampaignId(rawId);
    if (!id) return jsonError("Invalid campaign ID", 400);

    const campaign = await getCampaignSummaryById(id);
    if (!campaign) return jsonError("Campaign not found", 404);

    const stats =
      campaign.status === "completed" && campaign.stats
        ? campaign.stats
        : await computeCampaignStats(id);

    const progressPercent = computeWeightedProgress(
      campaign.status,
      campaign.stage,
      campaign.stageDone,
      campaign.stageTotal,
    );

    return NextResponse.json({
      campaign,
      stats,
      progressPercent,
    });
  } catch (err) {
    console.error("GET /api/campaigns/:id error:", err);
    return jsonError("Failed to fetch campaign details", 500);
  }
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  try {
    const { id: rawId } = await context.params;
    const id = validateCampaignId(rawId);
    if (!id) return jsonError("Invalid campaign ID", 400);

    const db = getDb();
    const deleted = await db
      .delete(schema.campaigns)
      .where(eq(schema.campaigns.id, id))
      .returning({ id: schema.campaigns.id });

    if (deleted.length === 0) {
      return jsonError("Campaign not found", 404);
    }

    return NextResponse.json({ deleted: true, id });
  } catch (err) {
    console.error("DELETE /api/campaigns/:id error:", err);
    return jsonError("Failed to delete campaign", 500);
  }
}
