import { COMPANY_LEGAL_SUFFIX_PATTERNS, FIRST_NAME_PREFIXES } from "./constants";

const PERSON_ALLOWED_CHAR_REGEX = /[^\p{L}\p{M}\s\-'.]/gu;
const COMPANY_ALLOWED_CHAR_REGEX = /[^\p{L}\p{M}\p{N}\s&+.'\-,]/gu;

const PREFIX_ALT = FIRST_NAME_PREFIXES.join("|");
const PREFIX_WITH_BOUNDARY_REGEX = new RegExp(
  `^(?:${PREFIX_ALT})\\.?(?=\\s|$)`,
  "iu",
);
const PREFIX_DOT_ATTACHED_REGEX = new RegExp(
  `^(?:${PREFIX_ALT})\\.(?=\\p{L})`,
  "iu",
);

const SUFFIX_ALT = COMPANY_LEGAL_SUFFIX_PATTERNS.join("|");
const TRAILING_COMPANY_SUFFIX_REGEX = new RegExp(
  `[\\s,]+(?:${SUFFIX_ALT})\\s*[,\\s]*$`,
  "iu",
);
const HEADLINE_SPLIT_REGEX = /\s+[-–—|•]\s+/;
const PARENTHETICAL_REGEX = /^(.*?)\s*\(([^()]+)\)\s*(.*)$/;

function collapseSpaces(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function stripPersonSymbols(raw: string): { value: string; removed: boolean } {
  const baseline = collapseSpaces(raw);
  const filtered = collapseSpaces(raw.replace(PERSON_ALLOWED_CHAR_REGEX, " "));
  return {
    value: filtered,
    removed: filtered !== baseline,
  };
}

function stripLeadingPrefixes(raw: string): { value: string; removed: boolean } {
  let current = collapseSpaces(raw);
  let removed = false;

  while (current.length > 0) {
    const boundaryMatch = current.match(PREFIX_WITH_BOUNDARY_REGEX);
    if (boundaryMatch) {
      current = collapseSpaces(current.slice(boundaryMatch[0].length));
      removed = true;
      continue;
    }

    const attachedMatch = current.match(PREFIX_DOT_ATTACHED_REGEX);
    if (attachedMatch) {
      current = collapseSpaces(current.slice(attachedMatch[0].length));
      removed = true;
      continue;
    }

    break;
  }

  return { value: current, removed };
}

export function cleanPersonFirstName(
  rawFirstName: string | null | undefined,
  rawFullName?: string | null,
): string {
  const firstTrimmed = collapseSpaces(rawFirstName ?? "");
  const fullTrimmed = collapseSpaces(rawFullName ?? "");

  if (firstTrimmed.length > 0) {
    const cleaned = cleanSinglePersonFirstCandidate(firstTrimmed, false);
    if (cleaned.length > 0) return cleaned;
  }

  if (fullTrimmed.length > 0) {
    return cleanSinglePersonFirstCandidate(fullTrimmed, true);
  }

  return "";
}

function cleanSinglePersonFirstCandidate(
  input: string,
  derivedFromFullName: boolean,
): string {
  const symbolResult = stripPersonSymbols(input);
  const prefixResult = stripLeadingPrefixes(symbolResult.value);
  const finalText = collapseSpaces(prefixResult.value);

  if (!finalText) return "";

  const words = finalText.split(" ").filter(Boolean);
  if (words.length <= 1) {
    return finalText;
  }

  if (symbolResult.removed || prefixResult.removed || derivedFromFullName) {
    return words[0] ?? finalText;
  }

  return finalText;
}

export function cleanPersonLastName(rawLastName: string | null | undefined): string {
  if (!rawLastName) return "";
  return stripPersonSymbols(rawLastName).value;
}

function stripTrailingLegalSuffixes(input: string): string {
  let current = collapseSpaces(input);

  while (current.length > 0) {
    const match = current.match(TRAILING_COMPANY_SUFFIX_REGEX);
    if (!match || match.index === undefined) break;

    const candidate = collapseSpaces(current.slice(0, match.index));
    if (!candidate) {
      // Never strip a suffix if nothing would remain
      break;
    }
    current = candidate;
  }

  return current;
}

function endsWithLegalSuffix(input: string): boolean {
  const trimmed = collapseSpaces(input);
  return TRAILING_COMPANY_SUFFIX_REGEX.test(trimmed);
}

export function cleanCompanyName(rawCompanyName: string | null | undefined): string {
  if (!rawCompanyName) return "";
  let current = collapseSpaces(rawCompanyName);
  if (!current) return "";

  // Handle parenthetical brand rules before suffix stripping
  let safetyCounter = 0;
  while (safetyCounter < 5) {
    safetyCounter++;
    const match = current.match(PARENTHETICAL_REGEX);
    if (!match) break;

    const before = collapseSpaces(match[1] ?? "");
    const inside = collapseSpaces(match[2] ?? "");
    const after = collapseSpaces(match[3] ?? "");

    if (before && endsWithLegalSuffix(before) && inside) {
      current = collapseSpaces(after ? `${inside} ${after}` : inside);
    } else {
      const combined = collapseSpaces(`${before} ${after}`);
      if (!combined) break;
      current = combined;
    }
  }

  // Remove extra headlines / taglines after spaced separator (-, –, —, |, •)
  const headlineIdx = current.search(HEADLINE_SPLIT_REGEX);
  if (headlineIdx > 0) {
    const leftSide = collapseSpaces(current.slice(0, headlineIdx));
    if (leftSide) {
      current = leftSide;
    }
  }

  // Remove emoji and decorative symbols while keeping &, +, ., ', -, alphanumerics (and comma temporarily for suffix matching)
  current = collapseSpaces(current.replace(COMPANY_ALLOWED_CHAR_REGEX, " "));

  // Repeatedly strip legal suffixes at the end
  current = stripTrailingLegalSuffixes(current);

  // Trim trailing punctuation (commas, colons, semicolons, stray dashes)
  current = collapseSpaces(current.replace(/[,;:\-–—]+$/g, ""));

  return current;
}
