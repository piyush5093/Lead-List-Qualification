import { and, asc, eq, gt, sql } from "drizzle-orm";
import { getDb, getPool, schema, type CampaignRow } from "@/db";
import { computeCampaignStats } from "@/lib/campaigns/stats";
import {
  checkDomainMatch,
  cleanCompanyName,
  cleanPersonFirstName,
  cleanPersonLastName,
  isPersonalEmail,
} from "@/lib/rules";
import { heartbeatCampaignLease, isPauseRequested } from "../lease";
import type { StageRunOutcome } from "./clean";

const FINALIZE_BATCH_SIZE = 5000;

export async function runFinalizeStage(
  campaign: CampaignRow,
  ownerId: string,
  deadlineMs: number,
): Promise<StageRunOutcome> {
  const db = getDb();
  const pool = getPool();

  // Never allow completion if unresolved scoring errors remain
  const errorCheckRes = await db.execute(sql`
    SELECT
      (SELECT count(*)::int FROM company_scores WHERE campaign_id = ${campaign.id} AND status = 'error') AS company_errors,
      (SELECT count(*)::int FROM title_scores WHERE campaign_id = ${campaign.id} AND status = 'error') AS title_errors
  `);
  const errs = (errorCheckRes.rows[0] ?? {}) as {
    company_errors?: number;
    title_errors?: number;
  };
  const totalErrors = Number(errs.company_errors ?? 0) + Number(errs.title_errors ?? 0);
  if (totalErrors > 0) {
    return {
      advanced: false,
      paused: false,
      failed: true,
      errorMessage: `Cannot finalize while ${totalErrors} unresolved scoring error(s) remain.`,
    };
  }

  let cursorId = campaign.finalizeCursorId;
  let stageDone = campaign.stageDone;
  let stageTotal = campaign.stageTotal;

  if (stageTotal <= 0) {
    const countRes = await db.execute(sql`
      SELECT count(*)::int AS total
      FROM leads
      WHERE campaign_id = ${campaign.id} AND status = 'title_fit'
    `);
    stageTotal = Number((countRes.rows[0] as { total?: number } | undefined)?.total ?? 0);
    await db
      .update(schema.campaigns)
      .set({ stageTotal, updatedAt: new Date() })
      .where(eq(schema.campaigns.id, campaign.id));
  }

  while (Date.now() < deadlineMs) {
    if (await isPauseRequested(campaign.id)) {
      return { advanced: false, paused: true, failed: false };
    }

    const batch = await db
      .select({
        id: schema.leads.id,
        emailDomain: schema.leads.emailDomain,
        firstName: schema.leads.firstName,
        lastName: schema.leads.lastName,
        fullName: schema.leads.fullName,
        companyName: schema.leads.companyName,
        companyDomain: schema.leads.companyDomain,
      })
      .from(schema.leads)
      .where(
        and(
          eq(schema.leads.campaignId, campaign.id),
          eq(schema.leads.status, "title_fit"),
          gt(schema.leads.id, cursorId),
        ),
      )
      .orderBy(asc(schema.leads.id))
      .limit(FINALIZE_BATCH_SIZE);

    if (batch.length === 0) {
      break;
    }

    const ids: number[] = [];
    const statuses: string[] = [];
    const dropReasons: Array<string | null> = [];
    const firstCleanList: Array<string | null> = [];
    const lastCleanList: Array<string | null> = [];
    const companyCleanList: Array<string | null> = [];

    for (const row of batch) {
      ids.push(row.id);
      const emailDomain = row.emailDomain ?? "";

      // A. Personal email check
      if (isPersonalEmail(emailDomain, row.companyDomain)) {
        statuses.push("dropped_personal_email");
        dropReasons.push(`Personal email provider (${emailDomain})`);
        firstCleanList.push(null);
        lastCleanList.push(null);
        companyCleanList.push(null);
        continue;
      }

      // B. Email domain matches company
      const domainRes = checkDomainMatch(
        emailDomain,
        row.companyDomain,
        row.companyName,
      );
      if (!domainRes.match) {
        statuses.push("dropped_domain_mismatch");
        dropReasons.push(domainRes.reason);
        firstCleanList.push(null);
        lastCleanList.push(null);
        companyCleanList.push(null);
        continue;
      }

      // C. Name cleaning on survivors
      statuses.push("qualified");
      dropReasons.push(null);
      firstCleanList.push(cleanPersonFirstName(row.firstName, row.fullName));
      lastCleanList.push(cleanPersonLastName(row.lastName));
      companyCleanList.push(cleanCompanyName(row.companyName));
    }

    await pool.query(
      `
      UPDATE leads AS l
      SET
        status = v.status,
        drop_reason = v.drop_reason,
        first_name_clean = v.first_name_clean,
        last_name_clean = v.last_name_clean,
        company_name_clean = v.company_name_clean
      FROM unnest(
        $1::bigint[],
        $2::text[],
        $3::text[],
        $4::text[],
        $5::text[],
        $6::text[]
      ) AS v(id, status, drop_reason, first_name_clean, last_name_clean, company_name_clean)
      WHERE l.id = v.id AND l.campaign_id = $7
      `,
      [
        ids,
        statuses,
        dropReasons,
        firstCleanList,
        lastCleanList,
        companyCleanList,
        campaign.id,
      ],
    );

    cursorId = batch[batch.length - 1]?.id ?? cursorId;
    stageDone += batch.length;

    await db
      .update(schema.campaigns)
      .set({
        finalizeCursorId: cursorId,
        stageDone: Math.min(stageTotal, stageDone),
        updatedAt: new Date(),
      })
      .where(eq(schema.campaigns.id, campaign.id));

    await heartbeatCampaignLease(campaign.id, ownerId);
  }

  // Ensure no title_fit rows remain
  const remainingRes = await db.execute(sql`
    SELECT EXISTS (
      SELECT 1 FROM leads WHERE campaign_id = ${campaign.id} AND status = 'title_fit'
    ) AS has_more
  `);
  const hasMore = Boolean(
    (remainingRes.rows[0] as { has_more?: boolean } | undefined)?.has_more,
  );
  if (hasMore) {
    return { advanced: false, paused: false, failed: false };
  }

  const stats = await computeCampaignStats(campaign.id);

  await db
    .update(schema.campaigns)
    .set({
      status: "completed",
      stats,
      stageDone: stageTotal,
      promptsStale: false,
      usedCompanyFitPrompt:
        campaign.usedCompanyFitPrompt ?? campaign.companyFitPrompt,
      usedTitleFitPrompt:
        campaign.usedTitleFitPrompt ?? campaign.titleFitPrompt,
      errorMessage: null,
      completedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(schema.campaigns.id, campaign.id));

  await heartbeatCampaignLease(campaign.id, ownerId);
  return { advanced: true, paused: false, failed: false };
}
