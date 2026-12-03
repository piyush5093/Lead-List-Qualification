import type { ZodType } from "zod";

export function stripMarkdownCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/^```(?:json)?\s*\r?\n([\s\S]*?)\r?\n?```$/i);
  if (fenceMatch?.[1]) {
    return fenceMatch[1].trim();
  }
  return trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
}

export function extractFirstJsonObject(raw: string): string | null {
  const text = stripMarkdownCodeFences(raw);
  const start = text.indexOf("{");
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escapeNext = false;

  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (escapeNext) {
      escapeNext = false;
      continue;
    }
    if (ch === "\\" && inString) {
      escapeNext = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;

    if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) {
        return text.slice(start, i + 1);
      }
    }
  }

  return null;
}

export function parseAndValidateJson<T>(rawContent: string, schema: ZodType<T>): T {
  const cleaned = stripMarkdownCodeFences(rawContent);
  let parsed: unknown;

  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const extracted = extractFirstJsonObject(rawContent);
    if (!extracted) {
      throw new Error(`LLM response did not contain valid JSON: ${rawContent.slice(0, 200)}`);
    }
    try {
      parsed = JSON.parse(extracted);
    } catch (err) {
      throw new Error(
        `Failed to parse extracted JSON from LLM response: ${(err as Error).message}`,
      );
    }
  }

  const result = schema.safeParse(parsed);
  if (!result.success) {
    throw new Error(`LLM JSON failed schema validation: ${result.error.message}`);
  }

  return result.data;
}
