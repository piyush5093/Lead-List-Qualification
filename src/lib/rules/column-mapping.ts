import type { CanonicalLeadField, ColumnMapping } from "@/db/schema";

export function normalizeHeader(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, "");
}

const FIELD_ALIAS_PRIORITY: Record<CanonicalLeadField, string[]> = {
  email: [
    "email",
    "emailaddress",
    "workemail",
    "businessemail",
    "primaryemail",
    "contactemail",
    "mail",
  ],
  first_name: ["firstname", "first", "givenname", "fname"],
  last_name: ["lastname", "last", "surname", "familyname", "lname"],
  full_name: ["fullname", "name", "contactname"],
  job_title: ["jobtitle", "title", "position", "designation", "role"],
  company_name: [
    "companyname",
    "company",
    "organization",
    "org",
    "account",
    "accountname",
    "employer",
  ],
  company_domain: [
    "companydomain",
    "domain",
    "companywebsite",
    "website",
    "companyurl",
    "url",
    "web",
  ],
  industry: ["companyindustry", "industry", "sector"],
  employee_count: [
    "companyemployeecount",
    "employeecount",
    "employees",
    "headcount",
    "companysize",
    "size",
  ],
  location: [
    "companylocation",
    "companycountry",
    "hqlocation",
    "location",
    "country",
    "city",
  ],
  description: [
    "companydescription",
    "description",
    "about",
    "shortdescription",
    "companyseodescription",
  ],
};

export const CANONICAL_FIELDS: CanonicalLeadField[] = [
  "email",
  "first_name",
  "last_name",
  "full_name",
  "job_title",
  "company_name",
  "company_domain",
  "industry",
  "employee_count",
  "location",
  "description",
];

export interface AutoMapResult {
  mapping: ColumnMapping;
  missingRequired: CanonicalLeadField[];
}

export function autoMapHeaders(headers: string[]): AutoMapResult {
  const normalizedPairs = headers.map((header) => ({
    raw: header,
    norm: normalizeHeader(header),
  }));

  const usedHeaders = new Set<string>();
  const mapping: ColumnMapping = {};

  for (const field of CANONICAL_FIELDS) {
    const aliases = FIELD_ALIAS_PRIORITY[field];
    let matched: string | null = null;

    for (const alias of aliases) {
      const candidate = normalizedPairs.find(
        (pair) => pair.norm === alias && !usedHeaders.has(pair.raw),
      );
      if (candidate) {
        matched = candidate.raw;
        usedHeaders.add(candidate.raw);
        break;
      }
    }

    mapping[field] = matched;
  }

  const missingRequired: CanonicalLeadField[] = [];
  if (!mapping.email) {
    missingRequired.push("email");
  }

  return { mapping, missingRequired };
}

export interface MappedLeadFields {
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  fullName: string | null;
  jobTitle: string | null;
  companyName: string | null;
  companyDomain: string | null;
  industry: string | null;
  employeeCount: string | null;
  location: string | null;
  description: string | null;
}

function getMappedValue(
  row: Record<string, string>,
  headerName: string | null | undefined,
): string | null {
  if (!headerName) return null;
  const val = row[headerName];
  if (val === undefined || val === null) return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function extractMappedLeadFields(
  row: Record<string, string>,
  mapping: ColumnMapping,
): MappedLeadFields {
  return {
    email: getMappedValue(row, mapping.email),
    firstName: getMappedValue(row, mapping.first_name),
    lastName: getMappedValue(row, mapping.last_name),
    fullName: getMappedValue(row, mapping.full_name),
    jobTitle: getMappedValue(row, mapping.job_title),
    companyName: getMappedValue(row, mapping.company_name),
    companyDomain: getMappedValue(row, mapping.company_domain),
    industry: getMappedValue(row, mapping.industry),
    employeeCount: getMappedValue(row, mapping.employee_count),
    location: getMappedValue(row, mapping.location),
    description: getMappedValue(row, mapping.description),
  };
}

const USEFUL_COMPANY_OTHER_HINTS = [
  "companysize",
  "companyindustrytags",
  "industrytags",
  "companyproductandservices",
  "productsandservices",
  "companyseodescription",
  "seodescription",
  "companycountry",
  "companystate",
  "companycity",
  "companytype",
  "companyannualrevenue",
  "annualrevenue",
  "companyfoundingyear",
  "foundingyear",
  "companytotalheadcountgrowth12months",
  "headcountgrowth",
  "companynumberoflocations",
];

export function extractCompanyOtherInfo(
  row: Record<string, string>,
  mapping: ColumnMapping,
): Record<string, string> {
  const mappedHeaders = new Set(
    Object.values(mapping).filter((v): v is string => Boolean(v)),
  );
  const result: Record<string, string> = {};

  for (const [header, value] of Object.entries(row)) {
    if (mappedHeaders.has(header)) continue;
    const trimmed = (value ?? "").trim();
    if (!trimmed) continue;

    const norm = normalizeHeader(header);
    const isUseful = USEFUL_COMPANY_OTHER_HINTS.some(
      (hint) => norm === hint || norm.includes(hint),
    );
    if (isUseful) {
      result[header] = trimmed.length > 400 ? `${trimmed.slice(0, 397)}...` : trimmed;
    }
  }

  return result;
}
