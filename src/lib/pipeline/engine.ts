import { eq } from "drizzle-orm";
import { getDb, schema, type CampaignStatus, type PipelineStage } from "@/db";
import { getLlmConfig } from "@/lib/llm";
import {
  acquireCampaignLease,
  createLeaseOwner,
  isPauseRequested,
  releaseCampaignLease,
} from "./lease";
import { runCleanStage, type StageRunOutcome } from "./stages/clean";
import { runPromptsStage } from "./stages/prompts";

export interface TickResult {
  acquiredLease: boolean;
  status: CampaignStatus;
  stage: PipelineStage;
  stageDone: number;
  stageTotal: number;
  paused: boolean;
  completed: boolean;
  failed: boolean;
  errorMessage: string | null;
}

export type StageExecutor = (
  campaign: typeof schema.campaigns.$inferSelect,
  ownerId: string,
  deadlineMs: number,
) => Promise<StageRunOutcome>;

export interface PipelineStageRegistry {
  companyFit?: StageExecutor;
  titleFit?: StageExecutor;
  finalize?: StageExecutor;
}

const stageRegistry: PipelineStageRegistry = {};

export function registerPipelineStages(handlers: PipelineStageRegistry) {
  Object.assign(stageRegistry, handlers);
}

export async function runTick(
  campaignId: string,
  budgetMs = getLlmConfig().tickBudgetMs,
): Promise<TickResult> {
  const db = getDb();
  const ownerId = createLeaseOwner();
  const deadlineMs = Date.now() + Math.max(2000, budgetMs);

  const initialCampaign = await acquireCampaignLease(campaignId, ownerId);
  if (!initialCampaign) {
    const existing = await db
      .select()
      .from(schema.campaigns)
      .where(eq(schema.campaigns.id, campaignId))
      .limit(1);
    const current = existing[0];
    if (!current) {
      throw new Error(`Campaign ${campaignId} not found`);
    }
    return {
      acquiredLease: false,
      status: current.status,
      stage: current.stage,
      stageDone: current.stageDone,
      stageTotal: current.stageTotal,
      paused: current.status === "paused",
      completed: current.status === "completed",
      failed: current.status === "failed",
      errorMessage: current.errorMessage,
    };
  }

  try {
    while (Date.now() < deadlineMs) {
      const rows = await db
        .select()
        .from(schema.campaigns)
        .where(eq(schema.campaigns.id, campaignId))
        .limit(1);
      const campaign = rows[0];
      if (!campaign) {
        throw new Error(`Campaign ${campaignId} disappeared during tick`);
      }

      if (campaign.pauseRequested || (await isPauseRequested(campaignId))) {
        await db
          .update(schema.campaigns)
          .set({ status: "paused", updatedAt: new Date() })
          .where(eq(schema.campaigns.id, campaignId));
        return {
          acquiredLease: true,
          status: "paused",
          stage: campaign.stage,
          stageDone: campaign.stageDone,
          stageTotal: campaign.stageTotal,
          paused: true,
          completed: false,
          failed: false,
          errorMessage: null,
        };
      }

      if (
        campaign.status === "completed" ||
        campaign.status === "paused" ||
        campaign.status === "failed"
      ) {
        return {
          acquiredLease: true,
          status: campaign.status,
          stage: campaign.stage,
          stageDone: campaign.stageDone,
          stageTotal: campaign.stageTotal,
          paused: campaign.status === "paused",
          completed: campaign.status === "completed",
          failed: campaign.status === "failed",
          errorMessage: campaign.errorMessage,
        };
      }

      let outcome: StageRunOutcome;

      if (campaign.stage === "import") {
        await db
          .update(schema.campaigns)
          .set({ stage: "clean", updatedAt: new Date() })
          .where(eq(schema.campaigns.id, campaignId));
        continue;
      } else if (campaign.stage === "clean") {
        outcome = await runCleanStage(campaign, ownerId, deadlineMs);
      } else if (campaign.stage === "prompts") {
        outcome = await runPromptsStage(campaign, ownerId);
      } else if (campaign.stage === "company_fit") {
        if (!stageRegistry.companyFit) {
          throw new Error("Company-fit stage executor not registered");
        }
        outcome = await stageRegistry.companyFit(campaign, ownerId, deadlineMs);
      } else if (campaign.stage === "title_fit") {
        if (!stageRegistry.titleFit) {
          throw new Error("Title-fit stage executor not registered");
        }
        outcome = await stageRegistry.titleFit(campaign, ownerId, deadlineMs);
      } else if (campaign.stage === "finalize") {
        if (!stageRegistry.finalize) {
          throw new Error("Finalize stage executor not registered");
        }
        outcome = await stageRegistry.finalize(campaign, ownerId, deadlineMs);
      } else {
        throw new Error(`Unsupported pipeline stage: ${campaign.stage}`);
      }

      if (outcome.paused) {
        await db
          .update(schema.campaigns)
          .set({ status: "paused", updatedAt: new Date() })
          .where(eq(schema.campaigns.id, campaignId));
        const afterPause = await db
          .select()
          .from(schema.campaigns)
          .where(eq(schema.campaigns.id, campaignId))
          .limit(1);
        const cur = afterPause[0] ?? campaign;
        return {
          acquiredLease: true,
          status: "paused",
          stage: cur.stage,
          stageDone: cur.stageDone,
          stageTotal: cur.stageTotal,
          paused: true,
          completed: false,
          failed: false,
          errorMessage: null,
        };
      }

      if (outcome.failed) {
        const msg = outcome.errorMessage ?? "Pipeline stage failed";
        await db
          .update(schema.campaigns)
          .set({
            status: "failed",
            errorMessage: msg,
            updatedAt: new Date(),
          })
          .where(eq(schema.campaigns.id, campaignId));
        const afterFail = await db
          .select()
          .from(schema.campaigns)
          .where(eq(schema.campaigns.id, campaignId))
          .limit(1);
        const cur = afterFail[0] ?? campaign;
        return {
          acquiredLease: true,
          status: "failed",
          stage: cur.stage,
          stageDone: cur.stageDone,
          stageTotal: cur.stageTotal,
          paused: false,
          completed: false,
          failed: true,
          errorMessage: msg,
        };
      }

      if (!outcome.advanced) {
        break;
      }
    }

    const latestRows = await db
      .select()
      .from(schema.campaigns)
      .where(eq(schema.campaigns.id, campaignId))
      .limit(1);
    const latest = latestRows[0] ?? initialCampaign;

    return {
      acquiredLease: true,
      status: latest.status,
      stage: latest.stage,
      stageDone: latest.stageDone,
      stageTotal: latest.stageTotal,
      paused: latest.status === "paused",
      completed: latest.status === "completed",
      failed: latest.status === "failed",
      errorMessage: latest.errorMessage,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await db
      .update(schema.campaigns)
      .set({
        status: "failed",
        errorMessage: msg,
        updatedAt: new Date(),
      })
      .where(eq(schema.campaigns.id, campaignId));
    throw err;
  } finally {
    await releaseCampaignLease(campaignId, ownerId);
  }
}
