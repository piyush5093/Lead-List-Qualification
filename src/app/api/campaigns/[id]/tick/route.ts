import { NextRequest, NextResponse } from "next/server";
import {
  getCampaignSummaryById,
  jsonError,
  validateCampaignId,
} from "@/lib/api-helpers";
import { computeCampaignStats, computeWeightedProgress } from "@/lib/campaigns/stats";
import { getLlmConfig } from "@/lib/llm";
import { runTick } from "@/lib/pipeline";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(_request: NextRequest, context: RouteContext) {
  try {
    const { id: rawId } = await context.params;
    const id = validateCampaignId(rawId);
    if (!id) return jsonError("Invalid campaign ID", 400);

    const existing = await getCampaignSummaryById(id);
    if (!existing) return jsonError("Campaign not found", 404);

    const { tickBudgetMs } = getLlmConfig();
    const tickResult = await runTick(id, tickBudgetMs);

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
      tickResult,
    });
  } catch (err) {
    console.error("POST /api/campaigns/:id/tick error:", err);
    return jsonError(
      err instanceof Error ? err.message : "Pipeline tick failed",
      500,
    );
  }
}
