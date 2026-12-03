import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import {
  getCampaignSummaryById,
  jsonError,
  validateCampaignId,
} from "@/lib/api-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UpdatePromptsSchema = z.object({
  companyFitPrompt: z.string().trim().min(10, "Company-fit prompt is too short"),
  titleFitPrompt: z.string().trim().min(10, "Title-fit prompt is too short"),
});

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { id: rawId } = await context.params;
    const id = validateCampaignId(rawId);
    if (!id) return jsonError("Invalid campaign ID", 400);

    const campaign = await getCampaignSummaryById(id);
    if (!campaign) return jsonError("Campaign not found", 404);

    return NextResponse.json({
      companyFitPrompt: campaign.companyFitPrompt,
      titleFitPrompt: campaign.titleFitPrompt,
      originalCompanyFitPrompt: campaign.originalCompanyFitPrompt,
      originalTitleFitPrompt: campaign.originalTitleFitPrompt,
      usedCompanyFitPrompt: campaign.usedCompanyFitPrompt,
      usedTitleFitPrompt: campaign.usedTitleFitPrompt,
      icpSummary: campaign.icpSummary,
      icpSegments: campaign.icpSegments,
      promptsStale: campaign.promptsStale,
    });
  } catch (err) {
    console.error("GET /api/campaigns/:id/prompts error:", err);
    return jsonError("Failed to load prompts", 500);
  }
}

export async function PUT(request: NextRequest, context: RouteContext) {
  try {
    const { id: rawId } = await context.params;
    const id = validateCampaignId(rawId);
    if (!id) return jsonError("Invalid campaign ID", 400);

    const campaign = await getCampaignSummaryById(id);
    if (!campaign) return jsonError("Campaign not found", 404);

    const body: unknown = await request.json();
    const parsed = UpdatePromptsSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("Invalid prompt update payload", 400, parsed.error.flatten());
    }

    const { companyFitPrompt, titleFitPrompt } = parsed.data;
    const hasRunScoring = Boolean(
      campaign.usedCompanyFitPrompt ||
        campaign.usedTitleFitPrompt ||
        campaign.status === "completed" ||
        campaign.stage === "title_fit" ||
        campaign.stage === "finalize",
    );

    const changedFromUsed =
      companyFitPrompt !== (campaign.usedCompanyFitPrompt ?? campaign.companyFitPrompt) ||
      titleFitPrompt !== (campaign.usedTitleFitPrompt ?? campaign.titleFitPrompt);

    const db = getDb();
    await db
      .update(schema.campaigns)
      .set({
        companyFitPrompt,
        titleFitPrompt,
        promptsStale: hasRunScoring && changedFromUsed ? true : campaign.promptsStale,
        updatedAt: new Date(),
      })
      .where(eq(schema.campaigns.id, id));

    const updated = await getCampaignSummaryById(id);
    return NextResponse.json({
      companyFitPrompt: updated?.companyFitPrompt,
      titleFitPrompt: updated?.titleFitPrompt,
      originalCompanyFitPrompt: updated?.originalCompanyFitPrompt,
      originalTitleFitPrompt: updated?.originalTitleFitPrompt,
      usedCompanyFitPrompt: updated?.usedCompanyFitPrompt,
      usedTitleFitPrompt: updated?.usedTitleFitPrompt,
      promptsStale: updated?.promptsStale ?? false,
    });
  } catch (err) {
    console.error("PUT /api/campaigns/:id/prompts error:", err);
    return jsonError("Failed to save prompts", 500);
  }
}
