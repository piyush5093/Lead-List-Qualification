import { and, asc, eq, gt, sql } from "drizzle-orm";
import { getDb, getPool, schema, type CampaignRow } from "@/db";
import {
  normalizeCompanyKey,
  normalizeTitleKey,
  validateEmail,
} from "@/lib/rules";
import { heartbeatCampaignLease, isPauseRequested } from "../lease";

const CLEAN_BATCH_SIZE = 5000;

export interface StageRunOutcome {
  advanced: boolean;
  paused: boolean;
  failed: boolean;
  errorMessage?: string;
}

export async function runCleanStage(
  campaign: CampaignRow,
  ownerId: string,
  deadlineMs: number,
): Promise<StageRunOutcome> {
  const db = getDb();
  const pool = getPool();

  let cursorRow = campaign.cleanCursorRow;
  let stageDone = campaign.stageDone;
  let stageTotal = campaign.stageTotal;

  if (stageTotal <= 0) {
    const countRes = await db.execute(sql`
      SELECT count(*)::int AS total FROM leads WHERE campaign_id = ${campaign.id}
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
        rowNumber: schema.leads.rowNumber,
        email: schema.leads.email,
        jobTitle: schema.leads.jobTitle,
        companyName: schema.leads.companyName,
        companyDomain: schema.leads.companyDomain,
      })
      .from(schema.leads)
      .where(
        and(
          eq(schema.leads.campaignId, campaign.id),
          gt(schema.leads.rowNumber, cursorRow),
        ),
      )
      .orderBy(asc(schema.leads.rowNumber))
      .limit(CLEAN_BATCH_SIZE);

    if (batch.length === 0) {
      break;
    }

    const ids: number[] = [];
    const statuses: string[] = [];
    const dropReasons: Array<string | null> = [];
    const emailNorms: Array<string | null> = [];
    const emailDomains: Array<string | null> = [];
    const companyKeys: Array<string | null> = [];
    const titleKeys: Array<string | null> = [];

    for (const row of batch) {
      const emailCheck = validateEmail(row.email);
      ids.push(row.id);
      if (!emailCheck.valid) {
        statuses.push(
          emailCheck.kind === "blank"
            ? "dropped_blank_email"
            : "dropped_malformed_email",
        );
        dropReasons.push(emailCheck.reason);
        emailNorms.push(null);
        emailDomains.push(null);
        companyKeys.push(null);
        titleKeys.push(null);
      } else {
        statuses.push("cleaned");
        dropReasons.push(null);
        emailNorms.push(emailCheck.emailNorm);
        emailDomains.push(emailCheck.emailDomain);
        companyKeys.push(normalizeCompanyKey(row.companyDomain, row.companyName));
        titleKeys.push(normalizeTitleKey(row.jobTitle));
      }
    }

    // Set-based single-query update via unnest (8 bind parameters for 5,000 rows)
    await pool.query(
      `
      UPDATE leads AS l
      SET
        status = v.status,
        drop_reason = v.drop_reason,
        email_norm = v.email_norm,
        email_domain = v.email_domain,
        company_key = v.company_key,
        title_key = v.title_key
      FROM unnest(
        $1::bigint[],
        $2::text[],
        $3::text[],
        $4::text[],
        $5::text[],
        $6::text[],
        $7::text[]
      ) AS v(id, status, drop_reason, email_norm, email_domain, company_key, title_key)
      WHERE l.id = v.id AND l.campaign_id = $8
      `,
      [
        ids,
        statuses,
        dropReasons,
        emailNorms,
        emailDomains,
        companyKeys,
        titleKeys,
        campaign.id,
      ],
    );

    cursorRow = batch[batch.length - 1]?.rowNumber ?? cursorRow;
    stageDone += batch.length;

    await db
      .update(schema.campaigns)
      .set({
        cleanCursorRow: cursorRow,
        stageDone: Math.min(stageTotal, stageDone),
        updatedAt: new Date(),
      })
      .where(eq(schema.campaigns.id, campaign.id));

    await heartbeatCampaignLease(campaign.id, ownerId);
  }

  // Check if any rows remain past cursorRow
  const remainingCheck = await db.execute(sql`
    SELECT EXISTS (
      SELECT 1 FROM leads WHERE campaign_id = ${campaign.id} AND row_number > ${cursorRow}
    ) AS has_more
  `);
  const hasMore = Boolean(
    (remainingCheck.rows[0] as { has_more?: boolean } | undefined)?.has_more,
  );
  if (hasMore) {
    return { advanced: false, paused: false, failed: false };
  }

  // Set-based SQL window-function deduplication keeping lowest row_number
  if (!campaign.cleanDedupeDone) {
    await db.execute(sql`
      WITH ranked AS (
        SELECT
          id,
          ROW_NUMBER() OVER (PARTITION BY email_norm ORDER BY row_number ASC) AS rn
        FROM leads
        WHERE campaign_id = ${campaign.id}
          AND status = 'cleaned'
          AND email_norm IS NOT NULL
      )
      UPDATE leads AS l
      SET
        status = 'dropped_duplicate_email',
        drop_reason = 'Duplicate email (kept earliest row)'
      FROM ranked r
      WHERE l.id = r.id
        AND l.campaign_id = ${campaign.id}
        AND r.rn > 1
    `);
  }

  await db
    .update(schema.campaigns)
    .set({
      cleanDedupeDone: true,
      stage: "prompts",
      stageDone: 0,
      stageTotal: 1,
      updatedAt: new Date(),
    })
    .where(eq(schema.campaigns.id, campaign.id));

  await heartbeatCampaignLease(campaign.id, ownerId);
  return { advanced: true, paused: false, failed: false };
}
