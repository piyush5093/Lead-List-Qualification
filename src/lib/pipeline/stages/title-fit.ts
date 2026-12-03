import pLimit from "p-limit";
import { and, asc, eq, sql } from "drizzle-orm";
import { getDb, getPool, schema, type CampaignRow, type FitVerdict } from "@/db";
import {
  buildTitleFitMessages,
  chatJson,
  getLlmConfig,
  isNonRetryableAuthError,
  TitleFitBatchResponseSchema,
} from "@/lib/llm";
import { heartbeatCampaignLease, isPauseRequested } from "../lease";
import type { StageRunOutcome } from "./clean";

interface PendingTitleScore {
  id: number;
  titleKey: string;
  segment: string;
  sampleTitle: string;
}

interface TitleOutcome {
  id: number;
  fit: FitVerdict;
  reason: string;
}

interface TitleError {
  id: number;
  error: string;
}

async function scoreTitleBatchRecursive(
  prompt: string,
  isMultiSegment: boolean,
  batch: PendingTitleScore[],
  depth = 0,
): Promise<{ ok: TitleOutcome[]; errors: TitleError[] }> {
  if (batch.length === 0) return { ok: [], errors: [] };

  const okMap = new Map<string, TitleOutcome>();
  const rowById = new Map(batch.map((r) => [String(r.id), r]));

  try {
    const messages = buildTitleFitMessages(
      prompt,
      batch.map((r) => ({
        id: String(r.id),
        job_title: r.sampleTitle,
        segment: isMultiSegment && r.segment ? r.segment : undefined,
      })),
    );
    const { data } = await chatJson(messages, TitleFitBatchResponseSchema);

    for (const item of data.results) {
      if (rowById.has(item.id) && !okMap.has(item.id)) {
        okMap.set(item.id, {
          id: Number(item.id),
          fit: item.fit,
          reason: item.reason.slice(0, 240),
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
        scoreTitleBatchRecursive(prompt, isMultiSegment, batch.slice(0, mid), depth + 1),
        scoreTitleBatchRecursive(prompt, isMultiSegment, batch.slice(mid), depth + 1),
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
  const errors: TitleError[] = [];

  if (missing.length > 0) {
    if (depth < 2) {
      const subSize = Math.max(1, Math.ceil(missing.length / 2));
      for (let i = 0; i < missing.length; i += subSize) {
        const subRes = await scoreTitleBatchRecursive(
          prompt,
          isMultiSegment,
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
          error: "LLM response omitted this title id after sub-batch retries",
        });
      }
    }
  }

  return {
    ok: Array.from(okMap.values()),
    errors,
  };
}

async function ensureTitleWorklist(
  campaign: CampaignRow,
  isMultiSegment: boolean,
): Promise<number> {
  const db = getDb();
  const countRes = await db.execute(sql`
    SELECT count(*)::int AS total FROM title_scores WHERE campaign_id = ${campaign.id}
  `);
  const existingTotal = Number(
    (countRes.rows[0] as { total?: number } | undefined)?.total ?? 0,
  );
  if (existingTotal > 0) return existingTotal;

  const distinctTitles = isMultiSegment
    ? await db.execute(sql`
        SELECT DISTINCT ON (COALESCE(title_key, ''), COALESCE(NULLIF(matched_segment, ''), ''))
          COALESCE(title_key, '') AS title_key,
          COALESCE(NULLIF(matched_segment, ''), '') AS segment,
          COALESCE(job_title, '') AS sample_title
        FROM leads
        WHERE campaign_id = ${campaign.id}
          AND status = 'company_fit'
        ORDER BY COALESCE(title_key, ''), COALESCE(NULLIF(matched_segment, ''), ''), row_number ASC
      `)
    : await db.execute(sql`
        SELECT DISTINCT ON (COALESCE(title_key, ''))
          COALESCE(title_key, '') AS title_key,
          ''::text AS segment,
          COALESCE(job_title, '') AS sample_title
        FROM leads
        WHERE campaign_id = ${campaign.id}
          AND status = 'company_fit'
        ORDER BY COALESCE(title_key, ''), row_number ASC
      `);

  const rowsToInsert = distinctTitles.rows.map((r) => {
    const row = r as {
      title_key: string;
      segment: string;
      sample_title: string;
    };
    const isBlank = row.title_key.trim().length === 0;
    return {
      campaignId: campaign.id,
      titleKey: row.title_key,
      segment: row.segment,
      sampleTitle: row.sample_title,
      fit: isBlank ? ("no_fit" as const) : null,
      reason: isBlank ? "Blank job title" : null,
      status: isBlank ? ("done" as const) : ("pending" as const),
    };
  });

  for (let i = 0; i < rowsToInsert.length; i += 500) {
    await db
      .insert(schema.titleScores)
      .values(rowsToInsert.slice(i, i + 500))
      .onConflictDoNothing({
        target: [
          schema.titleScores.campaignId,
          schema.titleScores.titleKey,
          schema.titleScores.segment,
        ],
      });
  }

  const afterCountRes = await db.execute(sql`
    SELECT count(*)::int AS total FROM title_scores WHERE campaign_id = ${campaign.id}
  `);
  return Number(
    (afterCountRes.rows[0] as { total?: number } | undefined)?.total ?? 0,
  );
}

export async function runTitleFitStage(
  campaign: CampaignRow,
  ownerId: string,
  deadlineMs: number,
): Promise<StageRunOutcome> {
  const db = getDb();
  const pool = getPool();
  const cfg = getLlmConfig();

  const prompt = campaign.titleFitPrompt?.trim();
  if (!prompt) {
    return {
      advanced: false,
      paused: false,
      failed: true,
      errorMessage: "Title-fit prompt is missing",
    };
  }

  const isMultiSegment = (campaign.icpSegments?.length ?? 0) > 1;
  const totalTitles = await ensureTitleWorklist(campaign, isMultiSegment);
  if (campaign.stageTotal !== totalTitles) {
    await db
      .update(schema.campaigns)
      .set({ stageTotal: totalTitles, updatedAt: new Date() })
      .where(eq(schema.campaigns.id, campaign.id));
  }

  const limit = pLimit(Math.max(1, cfg.concurrency));
  const batchSize = Math.max(1, cfg.titleFitBatchSize);
  const roundLimit = batchSize * Math.max(1, cfg.concurrency);

  while (Date.now() < deadlineMs) {
    if (await isPauseRequested(campaign.id)) {
      return { advanced: false, paused: true, failed: false };
    }

    const pendingRows = await db
      .select({
        id: schema.titleScores.id,
        titleKey: schema.titleScores.titleKey,
        segment: schema.titleScores.segment,
        sampleTitle: schema.titleScores.sampleTitle,
      })
      .from(schema.titleScores)
      .where(
        and(
          eq(schema.titleScores.campaignId, campaign.id),
          eq(schema.titleScores.status, "pending"),
        ),
      )
      .orderBy(asc(schema.titleScores.id))
      .limit(roundLimit);

    if (pendingRows.length === 0) {
      break;
    }

    const batches: PendingTitleScore[][] = [];
    for (let i = 0; i < pendingRows.length; i += batchSize) {
      batches.push(pendingRows.slice(i, i + batchSize));
    }

    const batchResults = await Promise.all(
      batches.map((b) =>
        limit(() => scoreTitleBatchRecursive(prompt, isMultiSegment, b)),
      ),
    );

    const allOk: TitleOutcome[] = [];
    const allErrors: TitleError[] = [];
    for (const res of batchResults) {
      allOk.push(...res.ok);
      allErrors.push(...res.errors);
    }

    if (allOk.length > 0) {
      await pool.query(
        `
        UPDATE title_scores AS ts
        SET
          fit = v.fit,
          reason = v.reason,
          status = 'done',
          attempts = ts.attempts + 1,
          error = NULL,
          updated_at = NOW()
        FROM unnest($1::bigint[], $2::text[], $3::text[])
          AS v(id, fit, reason)
        WHERE ts.id = v.id AND ts.campaign_id = $4
        `,
        [
          allOk.map((x) => x.id),
          allOk.map((x) => x.fit),
          allOk.map((x) => x.reason),
          campaign.id,
        ],
      );
    }

    if (allErrors.length > 0) {
      await pool.query(
        `
        UPDATE title_scores AS ts
        SET
          status = 'error',
          attempts = ts.attempts + 1,
          error = v.error,
          updated_at = NOW()
        FROM unnest($1::bigint[], $2::text[]) AS v(id, error)
        WHERE ts.id = v.id AND ts.campaign_id = $3
        `,
        [allErrors.map((x) => x.id), allErrors.map((x) => x.error), campaign.id],
      );
    }

    const doneRes = await db.execute(sql`
      SELECT count(*)::int AS done
      FROM title_scores
      WHERE campaign_id = ${campaign.id} AND status = 'done'
    `);
    const stageDone = Number(
      (doneRes.rows[0] as { done?: number } | undefined)?.done ?? 0,
    );

    await db
      .update(schema.campaigns)
      .set({ stageDone, stageTotal: totalTitles, updatedAt: new Date() })
      .where(eq(schema.campaigns.id, campaign.id));

    await heartbeatCampaignLease(campaign.id, ownerId);
  }

  const statusCountsRes = await db.execute(sql`
    SELECT
      count(*) FILTER (WHERE status = 'pending')::int AS pending,
      count(*) FILTER (WHERE status = 'error')::int AS errors
    FROM title_scores
    WHERE campaign_id = ${campaign.id}
  `);
  const counts = (statusCountsRes.rows[0] ?? {}) as {
    pending?: number;
    errors?: number;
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
      errorMessage: `${errorCount} job title item(s) failed after retries. Click "Retry failed items" to continue.`,
    };
  }

  // Propagate title scores to company_fit leads in ONE set-based SQL update
  if (isMultiSegment) {
    await db.execute(sql`
      UPDATE leads AS l
      SET
        title_fit = ts.fit,
        title_fit_reason = ts.reason,
        status = CASE WHEN ts.fit = 'fit' THEN 'title_fit' ELSE 'title_no_fit' END,
        drop_reason = CASE WHEN ts.fit = 'fit' THEN NULL ELSE ts.reason END
      FROM title_scores ts
      WHERE l.campaign_id = ${campaign.id}
        AND ts.campaign_id = ${campaign.id}
        AND l.status = 'company_fit'
        AND COALESCE(l.title_key, '') = ts.title_key
        AND COALESCE(NULLIF(l.matched_segment, ''), '') = ts.segment
    `);
  } else {
    await db.execute(sql`
      UPDATE leads AS l
      SET
        title_fit = ts.fit,
        title_fit_reason = ts.reason,
        status = CASE WHEN ts.fit = 'fit' THEN 'title_fit' ELSE 'title_no_fit' END,
        drop_reason = CASE WHEN ts.fit = 'fit' THEN NULL ELSE ts.reason END
      FROM title_scores ts
      WHERE l.campaign_id = ${campaign.id}
        AND ts.campaign_id = ${campaign.id}
        AND l.status = 'company_fit'
        AND COALESCE(l.title_key, '') = ts.title_key
        AND ts.segment = ''
    `);
  }

  const titleFitCountRes = await db.execute(sql`
    SELECT count(*)::int AS total
    FROM leads
    WHERE campaign_id = ${campaign.id} AND status = 'title_fit'
  `);
  const finalizeTotal = Number(
    (titleFitCountRes.rows[0] as { total?: number } | undefined)?.total ?? 0,
  );

  await db
    .update(schema.campaigns)
    .set({
      usedTitleFitPrompt: prompt,
      stage: "finalize",
      stageDone: 0,
      stageTotal: finalizeTotal,
      finalizeCursorId: 0,
      updatedAt: new Date(),
    })
    .where(eq(schema.campaigns.id, campaign.id));

  await heartbeatCampaignLease(campaign.id, ownerId);
  return { advanced: true, paused: false, failed: false };
}
