import type { ColumnMapping } from "@/db/schema";

export const UTF8_BOM = "\uFEFF";

export function escapeCsvCell(value: string | null | undefined): string {
  const str = value ?? "";
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function formatCsvRow(cells: Array<string | null | undefined>): string {
  return cells.map((cell) => escapeCsvCell(cell)).join(",") + "\r\n";
}

export interface ExportableLead {
  raw: Record<string, string>;
  email: string | null;
  emailNorm: string | null;
  firstName: string | null;
  firstNameClean: string | null;
  lastName: string | null;
  lastNameClean: string | null;
  companyName: string | null;
  companyNameClean: string | null;
  companyFit: string | null;
  titleFit: string | null;
}

export function buildExportHeaders(
  detectedHeaders: string[],
  sampleRaw?: Record<string, string>,
): string[] {
  const baseHeaders =
    detectedHeaders.length > 0
      ? detectedHeaders
      : sampleRaw
        ? Object.keys(sampleRaw)
        : [];
  return [...baseHeaders, "company_fit", "title_fit"];
}

export function buildQualifiedCsvRowCells(
  baseHeaders: string[],
  lead: ExportableLead,
  mapping: ColumnMapping,
): string[] {
  const cells = baseHeaders.map((header) => {
    if (mapping.email && header === mapping.email) {
      return lead.emailNorm ?? (lead.email ?? "").trim().toLowerCase();
    }
    if (mapping.first_name && header === mapping.first_name) {
      return lead.firstNameClean ?? lead.firstName ?? "";
    }
    if (mapping.last_name && header === mapping.last_name) {
      return lead.lastNameClean ?? lead.lastName ?? "";
    }
    if (mapping.company_name && header === mapping.company_name) {
      return lead.companyNameClean ?? lead.companyName ?? "";
    }
    return lead.raw[header] ?? "";
  });

  cells.push(lead.companyFit ?? "");
  cells.push(lead.titleFit ?? "");
  return cells;
}

export function buildExportFilename(campaignName: string): string {
  const slug = campaignName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${slug || "campaign"}-qualified-leads.csv`;
}
