import OpenAI from "openai";
import type { ZodType } from "zod";
import { getLlmConfig, type LlmConfig } from "./config";
import { parseAndValidateJson } from "./json-parse";
import { runMockLlmCompletion } from "./mock-provider";
import type { ChatMessage } from "./prompts";
import { getGlobalLlmLimiter, withRetries } from "./rate-limiter";

export interface ChatJsonOptions {
  temperature?: number;
  maxAttempts?: number;
  configOverride?: Partial<LlmConfig>;
}

export interface ChatJsonResult<T> {
  data: T;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
}

const globalForOpenAi = globalThis as unknown as {
  openaiClients?: Map<string, OpenAI>;
};

function getOpenAiClient(apiKey: string, baseURL: string): OpenAI {
  if (!globalForOpenAi.openaiClients) {
    globalForOpenAi.openaiClients = new Map();
  }
  const cacheKey = `${baseURL}::${apiKey.slice(0, 8)}`;
  let client = globalForOpenAi.openaiClients.get(cacheKey);
  if (!client) {
    client = new OpenAI({
      apiKey,
      baseURL,
      timeout: 40_000,
      maxRetries: 0,
    });
    globalForOpenAi.openaiClients.set(cacheKey, client);
  }
  return client;
}

function isUnsupportedResponseFormatError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const status = (err as { status?: number }).status;
  const msg = String((err as { message?: string }).message ?? "").toLowerCase();
  return (
    status === 400 &&
    (msg.includes("response_format") ||
      msg.includes("json_object") ||
      msg.includes("unsupported"))
  );
}

export async function chatJson<T>(
  messages: ChatMessage[],
  schema: ZodType<T>,
  options: ChatJsonOptions = {},
): Promise<ChatJsonResult<T>> {
  const baseConfig = getLlmConfig();
  const cfg: LlmConfig = { ...baseConfig, ...options.configOverride };
  const temperature = options.temperature ?? 0;

  if (cfg.provider === "mock") {
    const raw = runMockLlmCompletion(messages);
    const data = parseAndValidateJson(raw, schema);
    return { data };
  }

  if (!cfg.apiKey) {
    throw new Error("LLM_API_KEY is not configured for openai-compatible provider");
  }
  if (!cfg.model) {
    throw new Error("LLM_MODEL is not configured for openai-compatible provider");
  }

  const client = getOpenAiClient(cfg.apiKey, cfg.baseUrl);
  const limiter = getGlobalLlmLimiter(cfg.concurrency, cfg.rpm);

  let allowJsonMode = true;

  return withRetries(
    async () => {
      return limiter.run(async () => {
        let completion;
        try {
          completion = await client.chat.completions.create({
            model: cfg.model,
            messages,
            temperature,
            ...(allowJsonMode ? { response_format: { type: "json_object" } } : {}),
          });
        } catch (err) {
          if (allowJsonMode && isUnsupportedResponseFormatError(err)) {
            allowJsonMode = false;
            completion = await client.chat.completions.create({
              model: cfg.model,
              messages,
              temperature,
            });
          } else {
            throw err;
          }
        }

        const rawContent = completion.choices[0]?.message?.content ?? "";
        const data = parseAndValidateJson(rawContent, schema);

        const usage = completion.usage
          ? {
              promptTokens: completion.usage.prompt_tokens,
              completionTokens: completion.usage.completion_tokens,
              totalTokens: completion.usage.total_tokens,
            }
          : undefined;

        if (usage?.totalTokens) {
          console.info(
            `[llm] model=${cfg.model} prompt_tokens=${usage.promptTokens ?? 0} completion_tokens=${usage.completionTokens ?? 0} total_tokens=${usage.totalTokens}`,
          );
        }

        return { data, usage };
      });
    },
    { maxAttempts: options.maxAttempts ?? 4 },
  );
}
