import dotenv from "dotenv";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb, getDb, schema, type ColumnMapping } from "@/db";
import { computeCampaignStats } from "@/lib/campaigns/stats";
import { runTick } from "@/lib/pipeline";
import {
  buildExportHeaders,
  buildQualifiedCsvRowCells,
  checkFunnelInvariants,
  extractMappedLeadFields,
} from "@/lib/rules";

dotenv.config({ path: ".env.local" });
dotenv.config();

const shouldSkipDbTests = process.env.SKIP_DB_TESTS === "1" || !process.env.DATABASE_URL;

const TEST_ICP_TEXT = `
Roister Ideal Customer Profile (v5)
Segment: Market Research & Consulting Firms
Industry: Professional Services, Consulting, Market Research & Consulting
HEADCOUNT: 51-100, 101-200
TARGET LOCATION: North America, Europe
PRIMARY BUYER TITLES: Chief Marketing Officer, Director of Sales
SECONDARY BUYER TITLES: VP of Strategy, Sales Manager
DISQUALIFYING SIGNALS: Construction, heavy manufacturing, no budget
`;

const TEST_MAPPING: ColumnMapping = {
  email: "Email",
  first_name: "First Name",
  last_name: "Last Name",
  full_name: "Full Name",
  job_title: "Title",
  company_name: "Company Name",
  company_domain: "Company Website",
  industry: "Company Industry",
  employee_count: "Company Employee Count",
  location: "Company Location",
  description: "Company Description",
};

const TEST_HEADERS = [
  "First Name",
  "Last Name",
  "Full Name",
  "Title",
  "Email",
  "Company Name",
  "Company Website",
  "Company Industry",
  "Company Employee Count",
  "Company Location",
  "Company Description",
];

function makeLeadRow(
  campaignId: string,
  rowNumber: number,
  cells: Record<string, string>,
) {
  const mapped = extractMappedLeadFields(cells, TEST_MAPPING);
  return {
    campaignId,
    rowNumber,
    raw: cells,
    email: mapped.email,
    firstName: mapped.firstName,
    lastName: mapped.lastName,
    fullName: mapped.fullName,
    jobTitle: mapped.jobTitle,
    companyName: mapped.companyName,
    companyDomain: mapped.companyDomain,
    industry: mapped.industry,
    employeeCount: mapped.employeeCount,
    location: mapped.location,
    description: mapped.description,
    status: "imported" as const,
  };
}

async function seedFixtureCampaign(name: string) {
  const db = getDb();
  const [campaign] = await db
    .insert(schema.campaigns)
    .values({
      name,
      status: "processing",
      stage: "clean",
      icpFilename: "icp.pdf",
      icpSize: 1024,
      icpMime: "application/pdf",
      icpText: TEST_ICP_TEXT,
      csvFilename: "fixture.csv",
      csvSize: 4096,
      detectedHeaders: TEST_HEADERS,
      columnMapping: TEST_MAPPING,
      totalRowsReceived: 12,
      stageDone: 0,
      stageTotal: 12,
    })
    .returning();

  if (!campaign) throw new Error("Failed to insert test campaign");

  // Include 1 corrupt import error row recorded separately
  await db.insert(schema.importErrors).values({
    campaignId: campaign.id,
    rowNumber: 13,
    message: "TooManyFields: Expected 11 columns but found 15",
    rawSnippet: "corrupt,csv,row,extra,fields",
  });

  const fixtureRows: Record<string, string>[] = [
    // 1. Blank email -> dropped_blank_email
    {
      "First Name": "Taylor",
      "Last Name": "Blank",
      "Full Name": "Taylor Blank",
      Title: "Director of Sales",
      Email: "   ",
      "Company Name": "Sparks Research, Inc.",
      "Company Website": "https://sparksresearch.com",
      "Company Industry": "market research",
      "Company Employee Count": "51-200",
      "Company Location": "United States",
      "Company Description": "Market research consultancy.",
    },
    // 2. Malformed email -> dropped_malformed_email
    {
      "First Name": "Casey",
      "Last Name": "Bad",
      "Full Name": "Casey Bad",
      Title: "Director of Sales",
      Email: "a@b",
      "Company Name": "Sparks Research, Inc.",
      "Company Website": "https://sparksresearch.com",
      "Company Industry": "market research",
      "Company Employee Count": "51-200",
      "Company Location": "United States",
      "Company Description": "Market research consultancy.",
    },
    // 3. First duplicate email (kept, qualified!) + name prefix cleaning + company suffix cleaning
    {
      "First Name": "Dr. Mary Ann",
      "Last Name": "Ochoa Guillén ★",
      "Full Name": "Dr. Mary Ann Ochoa Guillén",
      Title: "Director of Sales",
      Email: "DUP@sparksresearch.com",
      "Company Name": "Sparks Research, Inc.",
      "Company Website": "https://www.sparksresearch.com/about",
      "Company Industry": "market research",
      "Company Employee Count": "51-200",
      "Company Location": "United States",
      "Company Description": "Market research consultancy.",
    },
    // 4. Duplicate email (later row -> dropped_duplicate_email)
    {
      "First Name": "Dup",
      "Last Name": "Two",
      "Full Name": "Dup Two",
      Title: "Director of Sales",
      Email: "  dup@sparksresearch.com  ",
      "Company Name": "Sparks Research, Inc.",
      "Company Website": "https://sparksresearch.com",
      "Company Industry": "market research",
      "Company Employee Count": "51-200",
      "Company Location": "United States",
      "Company Description": "Market research consultancy.",
    },
    // 5. Company no fit (construction)
    {
      "First Name": "Bob",
      "Last Name": "Builder",
      "Full Name": "Bob Builder",
      Title: "Director of Sales",
      Email: "bob@titanbuild.com",
      "Company Name": "Titan Construction LLC",
      "Company Website": "https://titanbuild.com",
      "Company Industry": "construction",
      "Company Employee Count": "51-200",
      "Company Location": "United States",
      "Company Description": "Commercial construction contractor.",
    },
    // 6. Company no fit (too large: 1001-5000)
    {
      "First Name": "Big",
      "Last Name": "Corp",
      "Full Name": "Big Corp",
      Title: "Chief Marketing Officer",
      Email: "exec@bigresearch.com",
      "Company Name": "Big Research Corp.",
      "Company Website": "https://bigresearch.com",
      "Company Industry": "market research",
      "Company Employee Count": "1001-5000",
      "Company Location": "United States",
      "Company Description": "Global enterprise research.",
    },
    // 7. Company fit, Title no fit (Marketing Intern)
    {
      "First Name": "Intern",
      "Last Name": "User",
      "Full Name": "Intern User",
      Title: "Marketing Intern",
      Email: "intern@sparksresearch.com",
      "Company Name": "Sparks Research, Inc.",
      "Company Website": "https://sparksresearch.com",
      "Company Industry": "market research",
      "Company Employee Count": "51-200",
      "Company Location": "United States",
      "Company Description": "Market research consultancy.",
    },
    // 8. Company fit, Blank title -> title_no_fit
    {
      "First Name": "NoTitle",
      "Last Name": "User",
      "Full Name": "NoTitle User",
      Title: "",
      Email: "notitle@sparksresearch.com",
      "Company Name": "Sparks Research, Inc.",
      "Company Website": "https://sparksresearch.com",
      "Company Industry": "market research",
      "Company Employee Count": "51-200",
      "Company Location": "United States",
      "Company Description": "Market research consultancy.",
    },
    // 9. Company fit, Title fit, Personal email -> dropped_personal_email
    {
      "First Name": "Jane",
      "Last Name": "Personal",
      "Full Name": "Jane Personal",
      Title: "Chief Marketing Officer (CMO)",
      Email: "jane@gmail.com",
      "Company Name": "Sparks Research, Inc.",
      "Company Website": "https://sparksresearch.com",
      "Company Industry": "market research",
      "Company Employee Count": "51-200",
      "Company Location": "United States",
      "Company Description": "Market research consultancy.",
    },
    // 10. Company fit, Title fit, Domain mismatch -> dropped_domain_mismatch
    {
      "First Name": "Lee",
      "Last Name": "Mismatch",
      "Full Name": "Lee Mismatch",
      Title: "VP of Strategy",
      Email: "lee@otherco.com",
      "Company Name": "Sparks Research, Inc.",
      "Company Website": "https://sparksresearch.com",
      "Company Industry": "market research",
      "Company Employee Count": "51-200",
      "Company Location": "United States",
      "Company Description": "Market research consultancy.",
    },
    // 11. Qualified: variant TLD (.io vs .com) + emoji name cleaning + parenthetical company cleaning
    {
      "First Name": "🔥 Pat Smith",
      "Last Name": "Taylor",
      "Full Name": "🔥 Pat Smith Taylor",
      Title: "Sales Manager",
      Email: "pat@northwind.io",
      "Company Name": "NW, Inc (Northwind Insights)",
      "Company Website": "https://www.northwind.com",
      "Company Industry": "business consulting and services",
      "Company Employee Count": "101-200",
      "Company Location": "Toronto, Canada",
      "Company Description": "Market research and strategy consulting firm.",
    },
    // 12. Qualified: normal name stays multi-word + Gmail exception if gmail.com company
    {
      "First Name": "Jamie Lee",
      "Last Name": "Advisor",
      "Full Name": "Jamie Lee Advisor",
      Title: "Director of Sales",
      Email: "jamie@gmail.com",
      "Company Name": "Gmail Advisory - Powered by Insights",
      "Company Website": "https://gmail.com",
      "Company Industry": "market research",
      "Company Employee Count": "51-200",
      "Company Location": "United States",
      "Company Description": "Market research and consulting firm.",
    },
  ];

  await db
    .insert(schema.leads)
    .values(fixtureRows.map((row, idx) => makeLeadRow(campaign.id, idx + 1, row)));

  return campaign.id;
}

describe.skipIf(shouldSkipDbTests)("pipeline integration tests (PostgreSQL + mock LLM)", () => {
  const createdCampaignIds: string[] = [];

  beforeAll(async () => {
    process.env.LLM_PROVIDER = "mock";
    if (!shouldSkipDbTests) {
      await getDb().execute(sql`SELECT 1`);
    }
  });

  afterAll(async () => {
    const db = getDb();
    for (const id of createdCampaignIds) {
      await db.delete(schema.campaigns).where(eq(schema.campaigns.id, id));
    }
    await closeDb();
  });

  it("runs end-to-end qualification, verifies all counts/invariants, cleaning, and rerun", async () => {
    const db = getDb();
    const campaignId = await seedFixtureCampaign("Integration E2E Test");
    createdCampaignIds.push(campaignId);

    const res = await runTick(campaignId, 45_000);
    expect(res.completed).toBe(true);
    expect(res.status).toBe("completed");

    const stats = await computeCampaignStats(campaignId);
    expect(stats.totalImported).toBe(12);
    expect(stats.importErrors).toBe(1);
    expect(stats.droppedBlank).toBe(1);
    expect(stats.droppedMalformed).toBe(1);
    expect(stats.droppedDuplicate).toBe(1);
    expect(stats.remainingAfterPreprocessing).toBe(9);
    expect(stats.companyFit).toBe(7);
    expect(stats.companyNoFit).toBe(2);
    expect(stats.titleFit).toBe(5);
    expect(stats.titleNoFit).toBe(2);
    expect(stats.droppedPersonalEmail).toBe(1);
    expect(stats.droppedDomainMismatch).toBe(1);
    expect(stats.finalQualified).toBe(3);
    expect(stats.invariantsValid).toBe(true);
    expect(checkFunnelInvariants(stats).valid).toBe(true);

    // Check cleaned outputs & lowercased emails on qualified rows
    const qualified = await db
      .select()
      .from(schema.leads)
      .where(and(eq(schema.leads.campaignId, campaignId), eq(schema.leads.status, "qualified")));
    expect(qualified).toHaveLength(3);

    const byEmail = Object.fromEntries(qualified.map((l) => [l.emailNorm, l]));
    expect(byEmail["dup@sparksresearch.com"]?.firstNameClean).toBe("Mary");
    expect(byEmail["dup@sparksresearch.com"]?.lastNameClean).toBe("Ochoa Guillén");
    expect(byEmail["dup@sparksresearch.com"]?.companyNameClean).toBe("Sparks Research");

    expect(byEmail["pat@northwind.io"]?.firstNameClean).toBe("Pat");
    expect(byEmail["pat@northwind.io"]?.companyNameClean).toBe("Northwind Insights");

    expect(byEmail["jamie@gmail.com"]?.firstNameClean).toBe("Jamie Lee");
    expect(byEmail["jamie@gmail.com"]?.companyNameClean).toBe("Gmail Advisory");

    // Check export row formatting
    const headers = buildExportHeaders(TEST_HEADERS);
    expect(headers.slice(-2)).toEqual(["company_fit", "title_fit"]);
    const cells = buildQualifiedCsvRowCells(
      TEST_HEADERS,
      byEmail["dup@sparksresearch.com"]!,
      TEST_MAPPING,
    );
    expect(cells[0]).toBe("Mary");
    expect(cells[1]).toBe("Ochoa Guillén");
    expect(cells[4]).toBe("dup@sparksresearch.com");
    expect(cells[5]).toBe("Sparks Research");
    expect(cells.slice(-2)).toEqual(["fit", "fit"]);

    // Verify prompts snapshot saved
    const [camp] = await db
      .select()
      .from(schema.campaigns)
      .where(eq(schema.campaigns.id, campaignId));
    expect(camp?.usedCompanyFitPrompt).toBeTruthy();
    expect(camp?.usedTitleFitPrompt).toBeTruthy();

    // Verify rerun after editing prompt preserves preprocessing drops and re-scores
    await db.delete(schema.companyScores).where(eq(schema.companyScores.campaignId, campaignId));
    await db.delete(schema.titleScores).where(eq(schema.titleScores.campaignId, campaignId));
    await db.execute(sql`
      UPDATE leads
      SET
        status = 'cleaned',
        company_fit = NULL,
        company_fit_reason = NULL,
        matched_segment = NULL,
        title_fit = NULL,
        title_fit_reason = NULL,
        first_name_clean = NULL,
        last_name_clean = NULL,
        company_name_clean = NULL,
        drop_reason = NULL
      WHERE campaign_id = ${campaignId}
        AND status NOT IN ('imported', 'dropped_blank_email', 'dropped_malformed_email', 'dropped_duplicate_email')
    `);
    await db
      .update(schema.campaigns)
      .set({
        companyFitPrompt: "FORCE_ALL_FIT",
        titleFitPrompt: "FORCE_ALL_FIT",
        status: "processing",
        stage: "company_fit",
        promptsStale: false,
        stats: null,
        stageDone: 0,
        stageTotal: 0,
        finalizeCursorId: 0,
        completedAt: null,
      })
      .where(eq(schema.campaigns.id, campaignId));

    const rerunRes = await runTick(campaignId, 45_000);
    expect(rerunRes.completed).toBe(true);
    const rerunStats = await computeCampaignStats(campaignId);
    expect(rerunStats.droppedBlank).toBe(1);
    expect(rerunStats.droppedMalformed).toBe(1);
    expect(rerunStats.droppedDuplicate).toBe(1);
    expect(rerunStats.companyFit).toBe(9);
    expect(rerunStats.titleFit).toBe(8); // row 8 has blank title -> always no_fit
    expect(rerunStats.invariantsValid).toBe(true);
  });

  it("supports pause -> resume -> complete without losing progress", async () => {
    const db = getDb();
    const campaignId = await seedFixtureCampaign("Integration Pause/Resume Test");
    createdCampaignIds.push(campaignId);

    // Request pause immediately before first tick runs
    await db
      .update(schema.campaigns)
      .set({ pauseRequested: true })
      .where(eq(schema.campaigns.id, campaignId));

    const pausedTick = await runTick(campaignId, 45_000);
    expect(pausedTick.paused).toBe(true);
    expect(pausedTick.status).toBe("paused");

    // Resume and finish
    await db
      .update(schema.campaigns)
      .set({ status: "processing", pauseRequested: false })
      .where(eq(schema.campaigns.id, campaignId));

    const completedTick = await runTick(campaignId, 45_000);
    expect(completedTick.completed).toBe(true);
    const stats = await computeCampaignStats(campaignId);
    expect(stats.invariantsValid).toBe(true);
    expect(stats.finalQualified).toBe(3);
  });

  it("recovers from an expired lease without re-scoring completed company_scores", async () => {
    const db = getDb();
    const campaignId = await seedFixtureCampaign("Integration Crash Recovery Test");
    createdCampaignIds.push(campaignId);

    // Seed prompts + clean + partial company_scores as if worker crashed mid-stage
    await db
      .update(schema.campaigns)
      .set({
        companyFitPrompt: "Market Research & Consulting Firms, 51-200 employees, North America/Europe",
        titleFitPrompt: "Chief Marketing Officer, Director of Sales, VP of Strategy, Sales Manager",
      })
      .where(eq(schema.campaigns.id, campaignId));

    // Run clean only by pausing after clean? Let's just run until company_fit has worklist,
    // or directly simulate expired lease after seeding clean + 1 done company_score:
    await db.execute(sql`
      UPDATE leads
      SET
        status = CASE
          WHEN row_number = 1 THEN 'dropped_blank_email'
          WHEN row_number = 2 THEN 'dropped_malformed_email'
          WHEN row_number = 4 THEN 'dropped_duplicate_email'
          ELSE 'cleaned'
        END,
        email_norm = CASE WHEN row_number NOT IN (1, 2) THEN LOWER(TRIM(email)) ELSE NULL END,
        email_domain = CASE WHEN row_number NOT IN (1, 2) THEN SPLIT_PART(LOWER(TRIM(email)), '@', 2) ELSE NULL END,
        company_key = CASE WHEN row_number = 5 THEN 'dom:titanbuild.com' ELSE 'dom:sparksresearch.com' END,
        title_key = LOWER(TRIM(COALESCE(job_title, '')))
      WHERE campaign_id = ${campaignId}
    `);

    // Pre-seed one already-completed company_score with attempts = 1, and one pending
    const [doneCompany] = await db
      .insert(schema.companyScores)
      .values([
        {
          campaignId,
          companyKey: "dom:sparksresearch.com",
          sampleInput: {
            companyKey: "dom:sparksresearch.com",
            companyName: "Sparks Research, Inc.",
            companyDomain: "https://sparksresearch.com",
            industry: "market research",
            employeeCount: "51-200",
            location: "United States",
            description: "Market research firm",
            otherInfo: {},
          },
          fit: "fit",
          reason: "Pre-scored before simulated crash",
          matchedSegment: "Market Research & Consulting Firms",
          status: "done",
          attempts: 1,
        },
        {
          campaignId,
          companyKey: "dom:titanbuild.com",
          sampleInput: {
            companyKey: "dom:titanbuild.com",
            companyName: "Titan Construction LLC",
            companyDomain: "https://titanbuild.com",
            industry: "construction",
            employeeCount: "51-200",
            location: "United States",
            description: "Construction contractor",
            otherInfo: {},
          },
          status: "pending",
          attempts: 0,
        },
      ])
      .returning();

    // Simulate crashed worker holding an expired lease
    await db
      .update(schema.campaigns)
      .set({
        status: "processing",
        stage: "company_fit",
        leaseOwner: "dead-worker-crash-sim",
        leaseExpiresAt: new Date(Date.now() - 5 * 60_000),
      })
      .where(eq(schema.campaigns.id, campaignId));

    const recoveryRes = await runTick(campaignId, 45_000);
    expect(recoveryRes.acquiredLease).toBe(true);
    expect(recoveryRes.completed).toBe(true);

    // Pre-completed company_score MUST NOT have been re-scored (attempts remains 1 and reason preserved)
    const [afterDoneCompany] = await db
      .select()
      .from(schema.companyScores)
      .where(eq(schema.companyScores.id, doneCompany!.id));
    expect(afterDoneCompany?.attempts).toBe(1);
    expect(afterDoneCompany?.reason).toBe("Pre-scored before simulated crash");

    const stats = await computeCampaignStats(campaignId);
    expect(stats.invariantsValid).toBe(true);
  });
});
