export type EmailValidationResult =
  | { valid: true; emailNorm: string; emailDomain: string }
  | { valid: false; kind: "blank" | "malformed"; reason: string };

export function isBlankEmail(raw: string | null | undefined): boolean {
  return !raw || raw.trim().length === 0;
}

export function validateEmail(raw: string | null | undefined): EmailValidationResult {
  if (isBlankEmail(raw)) {
    return { valid: false, kind: "blank", reason: "Blank email" };
  }

  const trimmed = (raw as string).trim();
  if (trimmed.length > 254) {
    return { valid: false, kind: "malformed", reason: "Email exceeds 254 characters" };
  }

  if (/[\s,;<>]/.test(trimmed)) {
    return {
      valid: false,
      kind: "malformed",
      reason: "Email contains invalid whitespace, separators, or brackets",
    };
  }

  const atIndex = trimmed.indexOf("@");
  if (atIndex === -1 || atIndex !== trimmed.lastIndexOf("@")) {
    return { valid: false, kind: "malformed", reason: "Email must contain exactly one @" };
  }

  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1);

  if (local.length === 0 || local.length > 64) {
    return { valid: false, kind: "malformed", reason: "Invalid email local part length" };
  }

  if (local.startsWith(".") || local.endsWith(".") || local.includes("..")) {
    return { valid: false, kind: "malformed", reason: "Invalid dot placement in local part" };
  }

  if (domain.length === 0 || domain.startsWith(".") || domain.endsWith(".") || domain.includes("..")) {
    return { valid: false, kind: "malformed", reason: "Invalid email domain" };
  }

  const labels = domain.split(".");
  if (labels.length < 2) {
    return { valid: false, kind: "malformed", reason: "Domain must have at least two labels" };
  }

  for (const label of labels) {
    if (
      label.length === 0 ||
      label.length > 63 ||
      label.startsWith("-") ||
      label.endsWith("-") ||
      !/^[a-zA-Z0-9-]+$/.test(label)
    ) {
      return { valid: false, kind: "malformed", reason: "Invalid label in email domain" };
    }
  }

  const tld = labels[labels.length - 1] ?? "";
  if (tld.length < 2 || /^\d+$/.test(tld)) {
    return { valid: false, kind: "malformed", reason: "Invalid top-level domain" };
  }

  return {
    valid: true,
    emailNorm: trimmed.toLowerCase(),
    emailDomain: domain.toLowerCase(),
  };
}

export interface DeduplicateEmailItem {
  rowNumber: number;
  emailNorm: string;
}

export function partitionDuplicateEmails<T extends DeduplicateEmailItem>(
  items: T[],
): { kept: T[]; duplicates: T[] } {
  const sorted = [...items].sort((a, b) => a.rowNumber - b.rowNumber);
  const seen = new Set<string>();
  const kept: T[] = [];
  const duplicates: T[] = [];

  for (const item of sorted) {
    if (seen.has(item.emailNorm)) {
      duplicates.push(item);
    } else {
      seen.add(item.emailNorm);
      kept.push(item);
    }
  }

  return { kept, duplicates };
}
