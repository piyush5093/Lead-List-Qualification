import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  buildCompanyFitMessages,
  buildPromptGenerationMessages,
  buildTitleFitMessages,
  chatJson,
  CompanyFitBatchResponseSchema,
  compactCompanyItemForPrompt,
  extractFirstJsonObject,
  GeneratedPromptsSchema,
  parseAndValidateJson,
  RpmLimiter,
  stripMarkdownCodeFences,
  TitleFitBatchResponseSchema,
  withRetries,
} from "@/lib/llm";

describe("LLM JSON parsing and extraction", () => {
  const SimpleSchema = z.object({
    results: z.array(z.object({ id: z.string(), ok: z.boolean() })),
  });

  it("strips markdown fences and extracts first balanced JSON object", () => {
    const fenced = '```json\n{"results":[{"id":"1","ok":true}]}\n```';
    expect(stripMarkdownCodeFences(fenced)).toBe('{"results":[{"id":"1","ok":true}]}');
    expect(parseAndValidateJson(fenced, SimpleSchema)).toEqual({
      results: [{ id: "1", ok: true }],
    });

    const noisy =
      'Here is your result:\n{"results":[{"id":"a {braces} \\"quoted\\"","ok":false}]}\nThanks!';
    expect(extractFirstJsonObject(noisy)).toBe(
      '{"results":[{"id":"a {braces} \\"quoted\\"","ok":false}]}',
    );
    expect(parseAndValidateJson(noisy, SimpleSchema)).toEqual({
      results: [{ id: 'a {braces} "quoted"', ok: false }],
    });
  });

  it("throws on malformed JSON or schema mismatch", () => {
    expect(() => parseAndValidateJson("not json at all", SimpleSchema)).toThrow();
    expect(() =>
      parseAndValidateJson('{"results":[{"id":123,"ok":"nope"}]}', SimpleSchema),
    ).toThrow();
  });
});

describe("LLM retry and RPM limiter", () => {
  it("retries transient 429/500/parse failures and stops immediately on 401", async () => {
    let attempts = 0;
    const result = await withRetries(
      async () => {
        attempts++;
        if (attempts < 3) {
          const err = new Error("Rate limited") as Error & { status?: number };
          err.status = 429;
          throw err;
        }
        return "ok";
      },
      { maxAttempts: 4, baseDelayMs: 1, sleepFn: async () => {} },
    );
    expect(result).toBe("ok");
    expect(attempts).toBe(3);

    let authAttempts = 0;
    await expect(
      withRetries(
        async () => {
          authAttempts++;
          const err = new Error("Unauthorized") as Error & { status?: number };
          err.status = 401;
          throw err;
        },
        { maxAttempts: 4, baseDelayMs: 1, sleepFn: async () => {} },
      ),
    ).rejects.toThrow("Unauthorized");
    expect(authAttempts).toBe(1);
  });

  it("supports zero and positive RPM limits cleanly", async () => {
    const unlimited = new RpmLimiter(0);
    await unlimited.acquire();
    const limited = new RpmLimiter(100);
    await limited.acquire();
    await limited.acquire();
  });
});

describe("Prompt wrappers and deterministic mock provider", () => {
  it("wraps editable criteria with fixed untrusted-input guard and JSON contract", () => {
    const longDesc = "A".repeat(900);
    const compacted = compactCompanyItemForPrompt({
      id: "c1",
      name: "Acme",
      domain: "",
      industry: "Consulting",
      description: longDesc,
      other_info: { Empty: "   ", Kept: "Value" },
    });
    expect(compacted.domain).toBeUndefined();
    expect((compacted.description as string).length).toBe(700);
    expect(compacted.other_info).toEqual({ Kept: "Value" });

    const companyMsgs = buildCompanyFitMessages("Target Market Research 51-200", [
      { id: "c1", name: "Acme", industry: "Consulting" },
    ]);
    expect(companyMsgs[0]?.content).toContain("untrusted external data");
    expect(companyMsgs[0]?.content).toContain('"results"');
    expect(companyMsgs[0]?.content).toContain("Target Market Research 51-200");

    const titleMsgs = buildTitleFitMessages("Target CMO and Director of Sales", [
      { id: "t1", job_title: "Director of Sales", segment: "Market Research" },
    ]);
    expect(titleMsgs[0]?.content).toContain("untrusted external data");
    expect(titleMsgs[0]?.content).toContain("Target CMO and Director of Sales");
  });

  it("runs prompt generation, company fit, and title fit deterministically in mock mode", async () => {
    const promptMessages = buildPromptGenerationMessages(
      "Segment: Market Research & Consulting Firms\nHEADCOUNT: 51-100, 101-200\nTARGET LOCATION: North America, Europe\nPRIMARY BUYER TITLES: Chief Marketing Officer, Director of Sales",
    );
    const promptRes = await chatJson(promptMessages, GeneratedPromptsSchema, {
      configOverride: { provider: "mock" },
    });
    expect(promptRes.data.segments[0]?.name).toBe("Market Research & Consulting Firms");
    expect(promptRes.data.company_fit_prompt).toContain("51-200");
    expect(promptRes.data.title_fit_prompt).toContain("Director of Sales");

    const companyMessages = buildCompanyFitMessages(promptRes.data.company_fit_prompt, [
      {
        id: "fit-co",
        name: "Sparks Research",
        industry: "market research",
        employee_count: "51-200",
        location: "United States",
        description: "Full-service marketing research firm",
      },
      {
        id: "big-co",
        name: "MegaCorp",
        industry: "market research",
        employee_count: "1001-5000",
        location: "United States",
      },
      {
        id: "construction-co",
        name: "BuildIt",
        industry: "construction",
        employee_count: "51-200",
        location: "United States",
      },
      {
        id: "missing-co",
        name: "Mystery Co",
      },
    ]);
    const companyRes = await chatJson(companyMessages, CompanyFitBatchResponseSchema, {
      configOverride: { provider: "mock" },
    });
    const byCo = Object.fromEntries(companyRes.data.results.map((r) => [r.id, r]));
    expect(byCo["fit-co"]?.fit).toBe("fit");
    expect(byCo["big-co"]?.fit).toBe("no_fit");
    expect(byCo["construction-co"]?.fit).toBe("no_fit");
    expect(byCo["missing-co"]?.fit).toBe("no_fit");

    const titleMessages = buildTitleFitMessages(promptRes.data.title_fit_prompt, [
      { id: "t1", job_title: "Chief Marketing Officer (CMO)" },
      { id: "t2", job_title: "Director of Sales" },
      { id: "t3", job_title: "Marketing Intern" },
      { id: "t4", job_title: "" },
    ]);
    const titleRes = await chatJson(titleMessages, TitleFitBatchResponseSchema, {
      configOverride: { provider: "mock" },
    });
    const byTitle = Object.fromEntries(titleRes.data.results.map((r) => [r.id, r]));
    expect(byTitle["t1"]?.fit).toBe("fit");
    expect(byTitle["t2"]?.fit).toBe("fit");
    expect(byTitle["t3"]?.fit).toBe("no_fit");
    expect(byTitle["t4"]?.fit).toBe("no_fit");
  });
});
