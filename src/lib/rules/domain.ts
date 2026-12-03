import { parse as parseTld } from "tldts";
import { PERSONAL_EMAIL_DOMAIN_SET } from "./constants";
import { cleanCompanyName } from "./name-cleaning";

export interface ParsedDomainInfo {
  hostname: string;
  registrableDomain: string | null;
  label: string;
}

export function normalizeDomainLabel(label: string): string {
  return label.toLowerCase().replace(/-/g, "").replace(/[^a-z0-9]/g, "");
}

export function extractDomainInfo(input: string | null | undefined): ParsedDomainInfo | null {
  if (!input) return null;
  let candidate = input.trim().toLowerCase();
  if (!candidate) return null;

  if (candidate.includes("@") && !candidate.includes("://") && !candidate.includes("/")) {
    candidate = candidate.split("@").pop() ?? "";
  }

  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let hostname = "";
  try {
    const parsedUrl = new URL(candidate);
    hostname = parsedUrl.hostname.toLowerCase();
  } catch {
    hostname = candidate
      .replace(/^https?:\/\//i, "")
      .split(/[/?#]/)[0]
      ?.split(":")[0]
      ?.toLowerCase() ?? "";
  }

  hostname = hostname.replace(/^www\./, "").replace(/\.+$/, "");
  if (!hostname || !hostname.includes(".")) return null;

  const tldInfo = parseTld(hostname);
  const registrable = tldInfo.domain ? tldInfo.domain.toLowerCase() : null;
  const rawLabel = tldInfo.domainWithoutSuffix ?? hostname.split(".")[0] ?? "";
  const label = normalizeDomainLabel(rawLabel);

  if (!label) return null;

  return {
    hostname,
    registrableDomain: registrable,
    label,
  };
}

export function isPersonalEmail(
  emailDomain: string,
  companyDomainRaw: string | null | undefined,
): boolean {
  const normalizedEmailDomain = emailDomain.trim().toLowerCase();
  if (!PERSONAL_EMAIL_DOMAIN_SET.has(normalizedEmailDomain)) {
    return false;
  }

  const companyDomain = extractDomainInfo(companyDomainRaw);
  if (companyDomain) {
    if (
      companyDomain.registrableDomain === normalizedEmailDomain ||
      companyDomain.hostname === normalizedEmailDomain
    ) {
      return false;
    }
  }

  return true;
}

export function normalizeCompanyNameForDomainFallback(
  companyName: string | null | undefined,
): string {
  if (!companyName) return "";
  const cleaned = cleanCompanyName(companyName);
  const alphaCleaned = cleaned.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (alphaCleaned) return alphaCleaned;
  return companyName.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function checkDomainMatch(
  emailDomain: string,
  companyDomainRaw: string | null | undefined,
  companyName: string | null | undefined,
): { match: boolean; reason: string } {
  const emailInfo = extractDomainInfo(emailDomain);
  if (!emailInfo) {
    return { match: false, reason: "Invalid email domain" };
  }

  const companyInfo = extractDomainInfo(companyDomainRaw);
  if (companyInfo) {
    if (
      emailInfo.hostname === companyInfo.hostname ||
      emailInfo.hostname.endsWith(`.${companyInfo.hostname}`) ||
      (companyInfo.registrableDomain !== null &&
        emailInfo.registrableDomain === companyInfo.registrableDomain)
    ) {
      return { match: true, reason: "Email domain matches company domain" };
    }

    if (emailInfo.label && companyInfo.label && emailInfo.label === companyInfo.label) {
      return {
        match: true,
        reason: "Email domain label matches company domain (variant TLD/hyphenation)",
      };
    }

    return {
      match: false,
      reason: `Email domain (${emailInfo.hostname}) does not match company domain (${companyInfo.hostname})`,
    };
  }

  const companyFallback = normalizeCompanyNameForDomainFallback(companyName);
  if (companyFallback && emailInfo.label === companyFallback) {
    return {
      match: true,
      reason: "Email domain matches normalized company name",
    };
  }

  return {
    match: false,
    reason: `Email domain (${emailInfo.hostname}) does not match company`,
  };
}
