import { extractDomainInfo } from "./domain";
import { cleanCompanyName } from "./name-cleaning";

const AGGREGATOR_HOSTS = new Set([
  "linktr.ee",
  "linkedin.com",
  "facebook.com",
  "instagram.com",
  "x.com",
  "twitter.com",
]);

export function normalizeCompanyKey(
  companyDomain: string | null | undefined,
  companyName: string | null | undefined,
): string {
  const domainInfo = extractDomainInfo(companyDomain);
  if (domainInfo) {
    if (domainInfo.registrableDomain && AGGREGATOR_HOSTS.has(domainInfo.registrableDomain)) {
      const nameFallback = cleanCompanyName(companyName)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
      if (nameFallback) return `name:${nameFallback}`;
    }
    return `dom:${domainInfo.hostname}`;
  }

  const cleanedName = cleanCompanyName(companyName || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

  if (cleanedName) {
    return `name:${cleanedName}`;
  }

  const rawFallback = (companyName ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

  return rawFallback ? `name:${rawFallback}` : "unknown";
}

export function normalizeTitleKey(jobTitle: string | null | undefined): string {
  return (jobTitle ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}
