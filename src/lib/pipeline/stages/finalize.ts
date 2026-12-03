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
import { DEFAULT_LEASE_TTL_MS } from "../lease";
import type { StageRunOutcome } from "./clean";

const FINALIZE_BATCH_SIZE = 5000;

export async function runFinalizeStage(
  campaign: CampaignRow,
  ownerId: string,
  deadlineMs: number,
): Promise<StageRunOutcome> {
  const db = getDb();
  const pool = getPool();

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
  const stageTotal = campaign.stageTotal;
  let exhausted = false;

  while (Date.now() < deadlineMs) {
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
      exhausted = true;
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

      if (isPersonalEmail(emailDomain, row.companyDomain)) {
        statuses.push("dropped_personal_email");
        dropReasons.push(`Personal email provider (${emailDomain})`);
        firstCleanList.push(null);
        lastCleanList.push(null);
        companyCleanList.push(null);
        continue;
      }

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

    const updatedRows = await db
      .update(schema.campaigns)
      .set({
        finalizeCursorId: cursorId,
        stageDone: stageTotal > 0 ? Math.min(stageTotal, stageDone) : stageDone,
        leaseExpiresAt: new Date(Date.now() + DEFAULT_LEASE_TTL_MS),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(schema.campaigns.id, campaign.id),
          eq(schema.campaigns.leaseOwner, ownerId),
        ),
      )
      .returning({ pauseRequested: schema.campaigns.pauseRequested });

    if (updatedRows[0]?.pauseRequested) {
      return { advanced: false, paused: true, failed: false };
    }

    if (batch.length < FINALIZE_BATCH_SIZE) {
      exhausted = true;
      break;
    }
  }

  if (!exhausted) {
    return { advanced: false, paused: false, failed: false };
  }

  const stats = await computeCampaignStats(campaign.id);

  await db
    .update(schema.campaigns)
    .set({
      status: "completed",
      stats,
      stageDone: stageTotal > 0 ? stageTotal : stageDone,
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

  return { advanced: true, paused: false, failed: false };
}
