import { NextRequest, NextResponse } from "next/server";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema, type ColumnMapping } from "@/db";
import {
  getCampaignSummaryById,
  jsonError,
  validateCampaignId,
} from "@/lib/api-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ImportCompleteSchema = z.object({
  csvFilename: z.string().trim().min(1).max(300),
  csvSize: z.number().int().nonnegative(),
  detectedHeaders: z.array(z.string()),
  mapping: z.record(z.string(), z.string().nullable()),
  totalRows: z.number().int().nonnegative(),
  parseErrors: z
    .array(
      z.object({
        rowNumber: z.number().int().min(0),
        message: z.string().min(1),
        rawSnippet: z.string().max(1000).optional(),
      }),
    )
    .max(5000)
    .default([]),
});

type RouteContext = { params: Promise<{ id: string }> };

function nullifyFieldSql(header: string | null | undefined) {
  if (!header) return sql`NULL`;
  return sql`NULLIF(BTRIM(raw->>${header}), '')`;
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { id: rawId } = await context.params;
    const id = validateCampaignId(rawId);
    if (!id) return jsonError("Invalid campaign ID", 400);

    const campaign = await getCampaignSummaryById(id);
    if (!campaign) return jsonError("Campaign not found", 404);

    const body: unknown = await request.json();
    const parsed = ImportCompleteSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("Invalid import completion payload", 400, parsed.error.flatten());
    }

    const { csvFilename, csvSize, detectedHeaders, parseErrors } = parsed.data;
    const mapping = parsed.data.mapping as ColumnMapping;

    if (!mapping.email || !detectedHeaders.includes(mapping.email)) {
      return jsonError(
        "No valid email column mapped. An email column is required to run qualification.",
        400,
      );
    }

    if (!campaign.icpText) {
      return jsonError("ICP PDF must be uploaded before starting pipeline processing", 400);
    }

    const db = getDb();

    // Idempotently replace import errors on completion
    await db.delete(schema.importErrors).where(eq(schema.importErrors.campaignId, id));
    if (parseErrors.length > 0) {
      const errorRows = parseErrors.map((err) => ({
        campaignId: id,
        rowNumber: err.rowNumber,
        message: err.message,
        rawSnippet: err.rawSnippet ?? null,
      }));
      for (let i = 0; i < errorRows.length; i += 500) {
        await db.insert(schema.importErrors).values(errorRows.slice(i, i + 500));
      }
    }

    // Backfill mapped fields from raw JSONB if mapping changed after chunk uploads
    if (JSON.stringify(campaign.columnMapping ?? {}) !== JSON.stringify(mapping)) {
      await db.execute(sql`
        UPDATE leads
        SET
          email = ${nullifyFieldSql(mapping.email)},
          first_name = ${nullifyFieldSql(mapping.first_name)},
          last_name = ${nullifyFieldSql(mapping.last_name)},
          full_name = ${nullifyFieldSql(mapping.full_name)},
          job_title = ${nullifyFieldSql(mapping.job_title)},
          company_name = ${nullifyFieldSql(mapping.company_name)},
          company_domain = ${nullifyFieldSql(mapping.company_domain)},
          industry = ${nullifyFieldSql(mapping.industry)},
          employee_count = ${nullifyFieldSql(mapping.employee_count)},
          location = ${nullifyFieldSql(mapping.location)},
          description = ${nullifyFieldSql(mapping.description)}
        WHERE campaign_id = ${id}
      `);
    }

    const countResult = await db.execute(sql`
      SELECT count(*)::int AS count FROM leads WHERE campaign_id = ${id}
    `);
    const importedCount = Number(
      (countResult.rows[0] as { count?: number } | undefined)?.count ?? 0,
    );

    if (importedCount === 0 && parseErrors.length === 0) {
      return jsonError("The uploaded CSV contains zero lead rows", 400);
    }

    await db
      .update(schema.campaigns)
      .set({
        csvFilename,
        csvSize,
        detectedHeaders,
        columnMapping: mapping,
        totalRowsReceived: importedCount,
        stage: "clean",
        status: "processing",
        stageDone: 0,
        stageTotal: importedCount,
        cleanCursorRow: 0,
        cleanDedupeDone: false,
        finalizeCursorId: 0,
        pauseRequested: false,
        errorMessage: null,
        updatedAt: new Date(),
      })
      .where(eq(schema.campaigns.id, id));

    return NextResponse.json({
      importedCount,
      parseErrorCount: parseErrors.length,
      status: "processing",
      stage: "clean",
    });
  } catch (err) {
    console.error("POST /api/campaigns/:id/import/complete error:", err);
    return jsonError("Failed to finalize CSV import", 500);
  }
}
