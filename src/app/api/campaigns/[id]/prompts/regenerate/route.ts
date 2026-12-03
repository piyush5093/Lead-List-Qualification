import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import {
  getCampaignSummaryById,
  jsonError,
  validateCampaignId,
} from "@/lib/api-helpers";
import {
  buildPromptGenerationMessages,
  chatJson,
  GeneratedPromptsSchema,
} from "@/lib/llm";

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

    if (!campaign.icpText?.trim()) {
      return jsonError("No extracted ICP PDF text available for prompt generation", 400);
    }

    const messages = buildPromptGenerationMessages(campaign.icpText);
    const { data } = await chatJson(messages, GeneratedPromptsSchema);

    const hasRunScoring = Boolean(
      campaign.usedCompanyFitPrompt ||
        campaign.usedTitleFitPrompt ||
        campaign.status === "completed",
    );

    const db = getDb();
    await db
      .update(schema.campaigns)
      .set({
        icpSummary: data.icp_summary,
        icpSegments: data.segments,
        companyFitPrompt: data.company_fit_prompt,
        titleFitPrompt: data.title_fit_prompt,
        originalCompanyFitPrompt: data.company_fit_prompt,
        originalTitleFitPrompt: data.title_fit_prompt,
        promptsStale: hasRunScoring,
        updatedAt: new Date(),
      })
      .where(eq(schema.campaigns.id, id));

    return NextResponse.json({
      companyFitPrompt: data.company_fit_prompt,
      titleFitPrompt: data.title_fit_prompt,
      originalCompanyFitPrompt: data.company_fit_prompt,
      originalTitleFitPrompt: data.title_fit_prompt,
      icpSummary: data.icp_summary,
      icpSegments: data.segments,
      promptsStale: hasRunScoring,
    });
  } catch (err) {
    console.error("POST /api/campaigns/:id/prompts/regenerate error:", err);
    return jsonError(
      err instanceof Error ? err.message : "Failed to regenerate prompts from ICP",
      500,
    );
  }
}
