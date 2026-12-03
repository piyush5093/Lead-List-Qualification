import { sql } from "drizzle-orm";
import { getDb, type CampaignStats, type PipelineStage } from "@/db";
import { checkFunnelInvariants } from "@/lib/rules";

const STAGE_WEIGHTS: Record<PipelineStage, number> = {
  import: 10,
  clean: 10,
  prompts: 5,
  company_fit: 35,
  title_fit: 30,
  finalize: 10,
};

const STAGE_ORDER: PipelineStage[] = [
  "import",
  "clean",
  "prompts",
  "company_fit",
  "title_fit",
  "finalize",
];

export function computeWeightedProgress(
  status: string,
  stage: PipelineStage,
  stageDone: number,
  stageTotal: number,
): number {
  if (status === "completed") return 100;
  if (status === "draft") return 0;

  const idx = STAGE_ORDER.indexOf(stage);
  if (idx === -1) return 0;

  let pct = 0;
  for (let i = 0; i < idx; i++) {
    const s = STAGE_ORDER[i];
    if (s) pct += STAGE_WEIGHTS[s];
  }

  const currentWeight = STAGE_WEIGHTS[stage] ?? 0;
  if (stageTotal > 0) {
    const ratio = Math.min(1, Math.max(0, stageDone / stageTotal));
    pct += currentWeight * ratio;
  }

  return Math.min(99, Math.round(pct));
}

export async function computeCampaignStats(campaignId: string): Promise<CampaignStats> {
  const db = getDb();

  const [leadCountsRes, companyCountsRes, titleCountsRes, importErrRes] =
    await Promise.all([
      db.execute(sql`
        SELECT
          COUNT(*)::int AS total_imported,
          COUNT(*) FILTER (WHERE status = 'dropped_blank_email')::int AS dropped_blank,
          COUNT(*) FILTER (WHERE status = 'dropped_malformed_email')::int AS dropped_malformed,
          COUNT(*) FILTER (WHERE status = 'dropped_duplicate_email')::int AS dropped_duplicate,
          COUNT(*) FILTER (WHERE status NOT IN ('imported', 'dropped_blank_email', 'dropped_malformed_email', 'dropped_duplicate_email'))::int AS remaining_after_preprocessing,
          COUNT(*) FILTER (WHERE company_fit = 'fit')::int AS company_fit,
          COUNT(*) FILTER (WHERE company_fit = 'no_fit')::int AS company_no_fit,
          COUNT(*) FILTER (WHERE title_fit = 'fit')::int AS title_fit,
          COUNT(*) FILTER (WHERE title_fit = 'no_fit')::int AS title_no_fit,
          COUNT(*) FILTER (WHERE status = 'dropped_personal_email')::int AS dropped_personal_email,
          COUNT(*) FILTER (WHERE status = 'dropped_domain_mismatch')::int AS dropped_domain_mismatch,
          COUNT(*) FILTER (WHERE status = 'qualified')::int AS final_qualified
        FROM leads
        WHERE campaign_id = ${campaignId}
      `),
      db.execute(sql`
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE status = 'done')::int AS scored,
          COUNT(*) FILTER (WHERE status = 'error')::int AS errors
        FROM company_scores
        WHERE campaign_id = ${campaignId}
      `),
      db.execute(sql`
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE status = 'done')::int AS scored,
          COUNT(*) FILTER (WHERE status = 'error')::int AS errors
        FROM title_scores
        WHERE campaign_id = ${campaignId}
      `),
      db.execute(sql`
        SELECT COUNT(*)::int AS count
        FROM import_errors
        WHERE campaign_id = ${campaignId}
      `),
    ]);

  const l = (leadCountsRes.rows[0] ?? {}) as Record<string, number>;
  const c = (companyCountsRes.rows[0] ?? {}) as Record<string, number>;
  const t = (titleCountsRes.rows[0] ?? {}) as Record<string, number>;
  const e = (importErrRes.rows[0] ?? {}) as Record<string, number>;

  const base = {
    totalImported: Number(l.total_imported ?? 0),
    droppedBlank: Number(l.dropped_blank ?? 0),
    droppedMalformed: Number(l.dropped_malformed ?? 0),
    droppedDuplicate: Number(l.dropped_duplicate ?? 0),
    remainingAfterPreprocessing: Number(l.remaining_after_preprocessing ?? 0),
    companyFit: Number(l.company_fit ?? 0),
    companyNoFit: Number(l.company_no_fit ?? 0),
    titleFit: Number(l.title_fit ?? 0),
    titleNoFit: Number(l.title_no_fit ?? 0),
    droppedPersonalEmail: Number(l.dropped_personal_email ?? 0),
    droppedDomainMismatch: Number(l.dropped_domain_mismatch ?? 0),
    finalQualified: Number(l.final_qualified ?? 0),
  };

  const invariants = checkFunnelInvariants(base);

  return {
    ...base,
    importErrors: Number(e.count ?? 0),
    uniqueCompaniesTotal: Number(c.total ?? 0),
    uniqueCompaniesScored: Number(c.scored ?? 0),
    uniqueCompaniesError: Number(c.errors ?? 0),
    uniqueTitlesTotal: Number(t.total ?? 0),
    uniqueTitlesScored: Number(t.scored ?? 0),
    uniqueTitlesError: Number(t.errors ?? 0),
    invariantsValid: invariants.valid,
  };
}
