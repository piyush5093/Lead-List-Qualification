import { eq } from "drizzle-orm";
import { getDb, schema, type CampaignRow } from "@/db";
import {
  buildPromptGenerationMessages,
  chatJson,
  GeneratedPromptsSchema,
} from "@/lib/llm";
import { heartbeatCampaignLease, isPauseRequested } from "../lease";
import type { StageRunOutcome } from "./clean";

export async function runPromptsStage(
  campaign: CampaignRow,
  ownerId: string,
): Promise<StageRunOutcome> {
  if (await isPauseRequested(campaign.id)) {
    return { advanced: false, paused: true, failed: false };
  }

  const db = getDb();

  // If prompts already exist (e.g., pre-edited or regenerated), advance directly
  if (campaign.companyFitPrompt?.trim() && campaign.titleFitPrompt?.trim()) {
    await db
      .update(schema.campaigns)
      .set({
        stage: "company_fit",
        stageDone: 0,
        stageTotal: 0,
        updatedAt: new Date(),
      })
      .where(eq(schema.campaigns.id, campaign.id));
    await heartbeatCampaignLease(campaign.id, ownerId);
    return { advanced: true, paused: false, failed: false };
  }

  if (!campaign.icpText?.trim()) {
    return {
      advanced: false,
      paused: false,
      failed: true,
      errorMessage: "Cannot generate prompts without extracted ICP text",
    };
  }

  const messages = buildPromptGenerationMessages(campaign.icpText);
  const { data } = await chatJson(messages, GeneratedPromptsSchema);

  await db
    .update(schema.campaigns)
    .set({
      icpSummary: data.icp_summary,
      icpSegments: data.segments,
      companyFitPrompt: data.company_fit_prompt,
      titleFitPrompt: data.title_fit_prompt,
      originalCompanyFitPrompt: data.company_fit_prompt,
      originalTitleFitPrompt: data.title_fit_prompt,
      promptsStale: false,
      stage: "company_fit",
      stageDone: 0,
      stageTotal: 0,
      updatedAt: new Date(),
    })
    .where(eq(schema.campaigns.id, campaign.id));

  await heartbeatCampaignLease(campaign.id, ownerId);
  return { advanced: true, paused: false, failed: false };
}
