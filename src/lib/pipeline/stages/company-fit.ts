import pLimit from "p-limit";
import { and, asc, eq, sql } from "drizzle-orm";
import {
  getDb,
  getPool,
  schema,
  type CampaignRow,
  type CompanyScoreInput,
  type FitVerdict,
  type IcpSegment,
} from "@/db";
import {
  buildCompanyFitMessages,
  chatJson,
  CompanyFitBatchResponseSchema,
  getLlmConfig,
  isNonRetryableAuthError,
  type CompanyScoringItem,
} from "@/lib/llm";
import { extractCompanyOtherInfo } from "@/lib/rules";
import { heartbeatCampaignLease, isPauseRequested } from "../lease";
import type { StageRunOutcome } from "./clean";

interface PendingCompanyScore {
  id: number;
  companyKey: string;
  sampleInput: CompanyScoreInput;
}

interface CompanyOutcome {
  id: number;
  fit: FitVerdict;
  reason: string;
  matchedSegment: string | null;
}

interface CompanyError {
  id: number;
  error: string;
}

function toScoringItem(row: PendingCompanyScore): CompanyScoringItem {
  return {
    id: String(row.id),
    name: row.sampleInput.companyName,
    domain: row.sampleInput.companyDomain,
    industry: row.sampleInput.industry,
    employee_count: row.sampleInput.employeeCount,
    location: row.sampleInput.location,
    description: row.sampleInput.description,
    other_info: row.sampleInput.otherInfo,
  };
}

async function scoreBatchRecursive(
  prompt: string,
  segments: IcpSegment[],
  batch: PendingCompanyScore[],
  depth = 0,
): Promise<{ ok: CompanyOutcome[]; errors: CompanyError[] }> {
  if (batch.length === 0) return { ok: [], errors: [] };

  const okMap = new Map<string, CompanyOutcome>();
  const rowById = new Map(batch.map((r) => [String(r.id), r]));

  try {
    const messages = buildCompanyFitMessages(
      prompt,
      batch.map(toScoringItem),
      segments,
    );
    const { data } = await chatJson(messages, CompanyFitBatchResponseSchema);

    for (const item of data.results) {
      if (rowById.has(item.id) && !okMap.has(item.id)) {
        okMap.set(item.id, {
          id: Number(item.id),
          fit: item.fit,
          reason: item.reason.slice(0, 240),
          matchedSegment: item.matched_segment ?? null,
        });
      }
    }
  } catch (err) {
    if (isNonRetryableAuthError(err)) {
      throw err;
    }
    if (batch.length > 1 && depth < 2) {
      const mid = Math.ceil(batch.length / 2);
      const [left, right] = await Promise.all([
        scoreBatchRecursive(prompt, segments, batch.slice(0, mid), depth + 1),
        scoreBatchRecursive(prompt, segments, batch.slice(mid), depth + 1),
      ]);
      return {
        ok: [...left.ok, ...right.ok],
        errors: [...left.errors, ...right.errors],
      };
    }
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: [],
      errors: batch.map((r) => ({ id: r.id, error: msg.slice(0, 500) })),
    };
  }

  const missing = batch.filter((r) => !okMap.has(String(r.id)));
  const errors: CompanyError[] = [];

  if (missing.length > 0) {
    if (depth < 2) {
      const subSize = Math.max(1, Math.ceil(missing.length / 2));
      for (let i = 0; i < missing.length; i += subSize) {
        const subRes = await scoreBatchRecursive(
          prompt,
          segments,
          missing.slice(i, i + subSize),
          depth + 1,
        );
        for (const item of subRes.ok) okMap.set(String(item.id), item);
        errors.push(...subRes.errors);
      }
    } else {
      for (const m of missing) {
        errors.push({
          id: m.id,
          error: "LLM response omitted this company id after sub-batch retries",
        });
      }
    }
  }

  return {
    ok: Array.from(okMap.values()),
    errors,
  };
}

async function ensureCompanyWorklist(campaign: CampaignRow): Promise<number> {
  const db = getDb();
  const countRes = await db.execute(sql`
    SELECT count(*)::int AS total FROM company_scores WHERE campaign_id = ${campaign.id}
  `);
  const existingTotal = Number(
    (countRes.rows[0] as { total?: number } | undefined)?.total ?? 0,
  );
  if (existingTotal > 0) return existingTotal;

  const distinctCompanies = await db.execute(sql`
    SELECT DISTINCT ON (COALESCE(company_key, 'unknown'))
      COALESCE(company_key, 'unknown') AS company_key,
      company_name,
      company_domain,
      industry,
      employee_count,
      location,
      description,
      raw
    FROM leads
    WHERE campaign_id = ${campaign.id}
      AND status = 'cleaned'
    ORDER BY COALESCE(company_key, 'unknown'), row_number ASC
  `);

  const rowsToInsert = distinctCompanies.rows.map((r) => {
    const row = r as {
      company_key: string;
      company_name: string | null;
      company_domain: string | null;
      industry: string | null;
      employee_count: string | null;
      location: string | null;
      description: string | null;
      raw: Record<string, string>;
    };
    const sampleInput: CompanyScoreInput = {
      companyKey: row.company_key,
      companyName: row.company_name,
      companyDomain: row.company_domain,
      industry: row.industry,
      employeeCount: row.employee_count,
      location: row.location,
      description: row.description,
      otherInfo: extractCompanyOtherInfo(row.raw ?? {}, campaign.columnMapping ?? {}),
    };
    return {
      campaignId: campaign.id,
      companyKey: row.company_key,
      sampleInput,
      status: "pending" as const,
    };
  });

  for (let i = 0; i < rowsToInsert.length; i += 300) {
    await db
      .insert(schema.companyScores)
      .values(rowsToInsert.slice(i, i + 300))
      .onConflictDoNothing({
        target: [schema.companyScores.campaignId, schema.companyScores.companyKey],
      });
  }

  const afterCountRes = await db.execute(sql`
    SELECT count(*)::int AS total FROM company_scores WHERE campaign_id = ${campaign.id}
  `);
  return Number(
    (afterCountRes.rows[0] as { total?: number } | undefined)?.total ?? 0,
  );
}

export async function runCompanyFitStage(
  campaign: CampaignRow,
  ownerId: string,
  deadlineMs: number,
): Promise<StageRunOutcome> {
  const db = getDb();
  const pool = getPool();
  const cfg = getLlmConfig();

  const prompt = campaign.companyFitPrompt?.trim();
  if (!prompt) {
    return {
      advanced: false,
      paused: false,
      failed: true,
      errorMessage: "Company-fit prompt is missing",
    };
  }

  const totalCompanies = await ensureCompanyWorklist(campaign);
  if (campaign.stageTotal !== totalCompanies) {
    await db
      .update(schema.campaigns)
      .set({ stageTotal: totalCompanies, updatedAt: new Date() })
      .where(eq(schema.campaigns.id, campaign.id));
  }

  const limit = pLimit(Math.max(1, cfg.concurrency));
  const batchSize = Math.max(1, cfg.companyFitBatchSize);
  const roundLimit = batchSize * Math.max(1, cfg.concurrency);

  while (Date.now() < deadlineMs) {
    if (await isPauseRequested(campaign.id)) {
      return { advanced: false, paused: true, failed: false };
    }

    const pendingRows = await db
      .select({
        id: schema.companyScores.id,
        companyKey: schema.companyScores.companyKey,
        sampleInput: schema.companyScores.sampleInput,
      })
      .from(schema.companyScores)
      .where(
        and(
          eq(schema.companyScores.campaignId, campaign.id),
          eq(schema.companyScores.status, "pending"),
        ),
      )
      .orderBy(asc(schema.companyScores.id))
      .limit(roundLimit);

    if (pendingRows.length === 0) {
      break;
    }

    const batches: PendingCompanyScore[][] = [];
    for (let i = 0; i < pendingRows.length; i += batchSize) {
      batches.push(pendingRows.slice(i, i + batchSize));
    }

    const batchResults = await Promise.all(
      batches.map((b) =>
        limit(() => scoreBatchRecursive(prompt, campaign.icpSegments ?? [], b)),
      ),
    );

    const allOk: CompanyOutcome[] = [];
    const allErrors: CompanyError[] = [];
    for (const res of batchResults) {
      allOk.push(...res.ok);
      allErrors.push(...res.errors);
    }

    if (allOk.length > 0) {
      await pool.query(
        `
        UPDATE company_scores AS cs
        SET
          fit = v.fit,
          reason = v.reason,
          matched_segment = v.matched_segment,
          status = 'done',
          attempts = cs.attempts + 1,
          error = NULL,
          updated_at = NOW()
        FROM unnest($1::bigint[], $2::text[], $3::text[], $4::text[])
          AS v(id, fit, reason, matched_segment)
        WHERE cs.id = v.id AND cs.campaign_id = $5
        `,
        [
          allOk.map((x) => x.id),
          allOk.map((x) => x.fit),
          allOk.map((x) => x.reason),
          allOk.map((x) => x.matchedSegment),
          campaign.id,
        ],
      );
    }

    if (allErrors.length > 0) {
      await pool.query(
        `
        UPDATE company_scores AS cs
        SET
          status = 'error',
          attempts = cs.attempts + 1,
          error = v.error,
          updated_at = NOW()
        FROM unnest($1::bigint[], $2::text[]) AS v(id, error)
        WHERE cs.id = v.id AND cs.campaign_id = $3
        `,
        [allErrors.map((x) => x.id), allErrors.map((x) => x.error), campaign.id],
      );
    }

    const doneRes = await db.execute(sql`
      SELECT count(*)::int AS done
      FROM company_scores
      WHERE campaign_id = ${campaign.id} AND status = 'done'
    `);
    const stageDone = Number(
      (doneRes.rows[0] as { done?: number } | undefined)?.done ?? 0,
    );

    await db
      .update(schema.campaigns)
      .set({ stageDone, stageTotal: totalCompanies, updatedAt: new Date() })
      .where(eq(schema.campaigns.id, campaign.id));

    await heartbeatCampaignLease(campaign.id, ownerId);
  }

  const statusCountsRes = await db.execute(sql`
    SELECT
      count(*) FILTER (WHERE status = 'pending')::int AS pending,
      count(*) FILTER (WHERE status = 'error')::int AS errors,
      count(*) FILTER (WHERE status = 'done')::int AS done
    FROM company_scores
    WHERE campaign_id = ${campaign.id}
  `);
  const counts = (statusCountsRes.rows[0] ?? {}) as {
    pending?: number;
    errors?: number;
    done?: number;
  };
  const pendingCount = Number(counts.pending ?? 0);
  const errorCount = Number(counts.errors ?? 0);

  if (pendingCount > 0) {
    return { advanced: false, paused: false, failed: false };
  }

  if (errorCount > 0) {
    return {
      advanced: false,
      paused: false,
      failed: true,
      errorMessage: `${errorCount} company scoring item(s) failed after retries. Click "Retry failed items" to continue.`,
    };
  }

  // Propagate company scores to all cleaned leads in ONE set-based SQL update
  await db.execute(sql`
    UPDATE leads AS l
    SET
      company_fit = cs.fit,
      company_fit_reason = cs.reason,
      matched_segment = cs.matched_segment,
      status = CASE WHEN cs.fit = 'fit' THEN 'company_fit' ELSE 'company_no_fit' END,
      drop_reason = CASE WHEN cs.fit = 'fit' THEN NULL ELSE cs.reason END
    FROM company_scores cs
    WHERE l.campaign_id = ${campaign.id}
      AND cs.campaign_id = ${campaign.id}
      AND l.status = 'cleaned'
      AND COALESCE(l.company_key, 'unknown') = cs.company_key
  `);

  await db
    .update(schema.campaigns)
    .set({
      usedCompanyFitPrompt: prompt,
      stage: "title_fit",
      stageDone: 0,
      stageTotal: 0,
      updatedAt: new Date(),
    })
    .where(eq(schema.campaigns.id, campaign.id));

  await heartbeatCampaignLease(campaign.id, ownerId);
  return { advanced: true, paused: false, failed: false };
}
