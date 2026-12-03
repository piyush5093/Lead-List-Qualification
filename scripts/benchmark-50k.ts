import dotenv from "dotenv";
import { createReadStream } from "node:fs";
import path from "node:path";
import Papa from "papaparse";
import pLimit from "p-limit";
import { eq, sql } from "drizzle-orm";
import { closeDb, getDb, schema } from "../src/db";
import { computeCampaignStats } from "../src/lib/campaigns/stats";
import { runTick } from "../src/lib/pipeline";
import { bulkInsertLeads, type LeadInsertRecord } from "../src/lib/pipeline/import-leads";
import {
  autoMapHeaders,
  buildExportHeaders,
  buildQualifiedCsvRowCells,
  extractMappedLeadFields,
  formatCsvRow,
} from "../src/lib/rules";

dotenv.config({ path: ".env.local" });
dotenv.config();

async function main() {
  process.env.LLM_PROVIDER = "mock";
  const db = getDb();
  const csvPath = path.resolve(process.cwd(), "synthetic-50k-leads.csv");

  const startAll = Date.now();
  let campaignId: string | null = null;

  try {
    const [campaign] = await db
      .insert(schema.campaigns)
      .values({
        name: "Benchmark 50k Synthetic",
        status: "importing",
        stage: "import",
        icpFilename: "icp.pdf",
        icpSize: 1024,
        icpMime: "application/pdf",
        icpText:
          "Market Research & Consulting Firms, 51-200 employees, North America & Europe. Target titles: Chief Marketing Officer, Director of Sales, VP of Strategy, Sales Manager.",
      })
      .returning();

    campaignId = campaign!.id;

    // 1. Stream-parse CSV & bulk insert in chunks (same chunking pattern as browser + API)
    const tImportStart = Date.now();
    let headers: string[] = [];
    let mapping: ReturnType<typeof autoMapHeaders>["mapping"] = {};
    let rowNumber = 0;
    let buffer: LeadInsertRecord[] = [];

    const flushBatch = async (rows: LeadInsertRecord[]) => {
      await bulkInsertLeads(campaignId!, rows);
    };

    const flushLimit = pLimit(4);
    const batchFlushes: Promise<void>[] = [];

    await new Promise<void>((resolve, reject) => {
      Papa.parse<string[]>(createReadStream(csvPath), {
        header: false,
        skipEmptyLines: "greedy",
        step: (res) => {
          const row = res.data;
          if (headers.length === 0) {
            headers = row.map((h, i) => (i === 0 ? h.replace(/^\uFEFF/, "") : h));
            mapping = autoMapHeaders(headers).mapping;
            return;
          }
          rowNumber++;
          const cells: Record<string, string> = {};
          for (let i = 0; i < headers.length; i++) {
            cells[headers[i]!] = row[i] ?? "";
          }
          const mapped = extractMappedLeadFields(cells, mapping);
          buffer.push({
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
          });
          if (buffer.length >= 1000) {
            const toFlush = buffer;
            buffer = [];
            batchFlushes.push(flushLimit(() => flushBatch(toFlush)));
          }
        },
        complete: () => {
          if (buffer.length > 0) {
            batchFlushes.push(flushLimit(() => flushBatch(buffer)));
            buffer = [];
          }
          Promise.all(batchFlushes).then(() => resolve()).catch(reject);
        },
        error: reject,
      });
    });

    await db
      .update(schema.campaigns)
      .set({
        csvFilename: "synthetic-50k-leads.csv",
        detectedHeaders: headers,
        columnMapping: mapping,
        totalRowsReceived: rowNumber,
        stage: "clean",
        status: "processing",
        stageTotal: rowNumber,
      })
      .where(eq(schema.campaigns.id, campaignId));

    const importMs = Date.now() - tImportStart;
    console.log(`Import (50k rows): ${(importMs / 1000).toFixed(2)}s`);

    // 2. Run pipeline ticks to completion
    const tPipelineStart = Date.now();
    let ticks = 0;
    while (true) {
      ticks++;
      const tickRes = await runTick(campaignId, 45_000);
      console.log(
        `  Tick ${ticks}: stage=${tickRes.stage} status=${tickRes.status} done=${tickRes.stageDone}/${tickRes.stageTotal}`,
      );
      if (tickRes.completed || tickRes.failed) break;
    }
    const pipelineMs = Date.now() - tPipelineStart;
    console.log(`Pipeline total (clean -> finalize): ${(pipelineMs / 1000).toFixed(2)}s`);

    // 3. Verify stats & invariants
    const stats = await computeCampaignStats(campaignId);
    console.log("Stats:", stats);
    if (!stats.invariantsValid) {
      throw new Error("Funnel invariants failed on 50k benchmark!");
    }

    // 4. Measure leads pagination latency (page 1 & page 50)
    const tPageStart = Date.now();
    await db.execute(sql`
      SELECT id, email_norm, first_name_clean, company_name_clean, status
      FROM leads
      WHERE campaign_id = ${campaignId}
      ORDER BY row_number ASC, id ASC
      LIMIT 50 OFFSET 0
    `);
    const page1Ms = Date.now() - tPageStart;
    console.log(`Leads table page 1 latency: ${page1Ms}ms`);

    // 5. Measure keyset streaming export latency & memory delta
    const memBefore = process.memoryUsage().rss;
    const tExportStart = Date.now();
    let lastId = 0;
    let exportedCount = 0;
    const exportHeaders = buildExportHeaders(headers);
    void exportHeaders;
    while (true) {
      const batch = await db
        .select({
          id: schema.leads.id,
          raw: schema.leads.raw,
          email: schema.leads.email,
          emailNorm: schema.leads.emailNorm,
          firstName: schema.leads.firstName,
          firstNameClean: schema.leads.firstNameClean,
          lastName: schema.leads.lastName,
          lastNameClean: schema.leads.lastNameClean,
          companyName: schema.leads.companyName,
          companyNameClean: schema.leads.companyNameClean,
          companyFit: schema.leads.companyFit,
          titleFit: schema.leads.titleFit,
        })
        .from(schema.leads)
        .where(
          sql`${schema.leads.campaignId} = ${campaignId} AND ${schema.leads.status} = 'qualified' AND ${schema.leads.id} > ${lastId}`,
        )
        .orderBy(schema.leads.id)
        .limit(2500);
      if (batch.length === 0) break;
      for (const l of batch) {
        formatCsvRow(buildQualifiedCsvRowCells(headers, l, mapping));
        exportedCount++;
      }
      lastId = batch[batch.length - 1]!.id;
    }
    const exportMs = Date.now() - tExportStart;
    const memDeltaMb = ((process.memoryUsage().rss - memBefore) / (1024 * 1024)).toFixed(2);
    console.log(
      `Streaming keyset export (${exportedCount.toLocaleString()} qualified): ${exportMs}ms (RSS delta: ${memDeltaMb} MB)`,
    );
    console.log(`Total 50k E2E benchmark time: ${((Date.now() - startAll) / 1000).toFixed(2)}s`);
  } finally {
    if (campaignId) {
      await db.delete(schema.campaigns).where(eq(schema.campaigns.id, campaignId));
    }
    await closeDb();
  }
}

main().catch((err) => {
  console.error("50k benchmark failed:", err);
  process.exit(1);
});
