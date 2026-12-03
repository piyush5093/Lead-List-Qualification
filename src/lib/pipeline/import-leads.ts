import { getPool } from "@/db";

export interface LeadInsertRecord {
  rowNumber: number;
  raw: Record<string, string>;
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

export async function bulkInsertLeads(
  campaignId: string,
  records: LeadInsertRecord[],
): Promise<void> {
  if (records.length === 0) return;
  const pool = getPool();

  // Insert in 1,000-row batches using jsonb_to_recordset (only 2 bind parameters per query)
  for (let i = 0; i < records.length; i += 1000) {
    const slice = records.slice(i, i + 1000);
    await pool.query(
      `
      INSERT INTO leads (
        campaign_id, row_number, raw,
        email, first_name, last_name, full_name, job_title,
        company_name, company_domain, industry, employee_count, location, description,
        status
      )
      SELECT
        $1::uuid,
        r."rowNumber",
        r.raw,
        r.email,
        r."firstName",
        r."lastName",
        r."fullName",
        r."jobTitle",
        r."companyName",
        r."companyDomain",
        r.industry,
        r."employeeCount",
        r.location,
        r.description,
        'imported'
      FROM jsonb_to_recordset($2::jsonb) AS r(
        "rowNumber" int,
        raw jsonb,
        email text,
        "firstName" text,
        "lastName" text,
        "fullName" text,
        "jobTitle" text,
        "companyName" text,
        "companyDomain" text,
        industry text,
        "employeeCount" text,
        location text,
        description text
      )
      ON CONFLICT (campaign_id, row_number) DO NOTHING
      `,
      [campaignId, JSON.stringify(slice)],
    );
  }
}
