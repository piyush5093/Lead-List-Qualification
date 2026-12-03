export type LlmProviderType = "openai-compatible" | "mock";

export interface LlmConfig {
  provider: LlmProviderType;
  baseUrl: string;
  apiKey: string;
  model: string;
  concurrency: number;
  rpm: number;
  companyFitBatchSize: number;
  titleFitBatchSize: number;
  tickBudgetMs: number;
  maxRowsPerCampaign: number;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseNonNegativeInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

export function getLlmConfig(): LlmConfig {
  const providerRaw = (process.env.LLM_PROVIDER ?? "openai-compatible").trim().toLowerCase();
  const provider: LlmProviderType = providerRaw === "mock" ? "mock" : "openai-compatible";

  return {
    provider,
    baseUrl: (
      process.env.LLM_BASE_URL ??
      "https://generativelanguage.googleapis.com/v1beta/openai/"
    ).trim(),
    apiKey: (process.env.LLM_API_KEY ?? "").trim(),
    model: (process.env.LLM_MODEL ?? "").trim(),
    concurrency: parsePositiveInt(process.env.LLM_CONCURRENCY, 5),
    rpm: parseNonNegativeInt(process.env.LLM_RPM, 60),
    companyFitBatchSize: parsePositiveInt(process.env.COMPANY_FIT_BATCH_SIZE, 20),
    titleFitBatchSize: parsePositiveInt(process.env.TITLE_FIT_BATCH_SIZE, 60),
    tickBudgetMs: parsePositiveInt(process.env.TICK_BUDGET_MS, 45000),
    maxRowsPerCampaign: parsePositiveInt(process.env.MAX_ROWS_PER_CAMPAIGN, 100000),
  };
}

export interface PublicRuntimeSettings {
  llmProvider: LlmProviderType;
  llmModel: string;
  llmBaseUrlHost: string;
  llmConfigured: boolean;
  llmConcurrency: number;
  llmRpm: number;
  companyFitBatchSize: number;
  titleFitBatchSize: number;
  tickBudgetMs: number;
  maxRowsPerCampaign: number;
}

export function getPublicRuntimeSettings(): PublicRuntimeSettings {
  const cfg = getLlmConfig();
  let host = "unconfigured";
  try {
    if (cfg.baseUrl) {
      host = new URL(cfg.baseUrl).host;
    }
  } catch {
    host = "invalid-url";
  }

  return {
    llmProvider: cfg.provider,
    llmModel: cfg.provider === "mock" ? "deterministic-mock" : cfg.model || "(not set)",
    llmBaseUrlHost: cfg.provider === "mock" ? "local-mock" : host,
    llmConfigured:
      cfg.provider === "mock" || Boolean(cfg.apiKey && cfg.model && cfg.baseUrl),
    llmConcurrency: cfg.concurrency,
    llmRpm: cfg.rpm,
    companyFitBatchSize: cfg.companyFitBatchSize,
    titleFitBatchSize: cfg.titleFitBatchSize,
    tickBudgetMs: cfg.tickBudgetMs,
    maxRowsPerCampaign: cfg.maxRowsPerCampaign,
  };
}
