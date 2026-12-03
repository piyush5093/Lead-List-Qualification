import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema, type ColumnMapping, type NewLeadRow } from "@/db";
import {
  getCampaignSummaryById,
  jsonError,
  validateCampaignId,
} from "@/lib/api-helpers";
import { getLlmConfig } from "@/lib/llm";
import { extractMappedLeadFields } from "@/lib/rules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ImportChunkSchema = z.object({
  chunkIndex: z.number().int().min(0),
  mapping: z.record(z.string(), z.string().nullable()).optional(),
  rows: z
    .array(
      z.object({
        rowNumber: z.number().int().min(1),
        cells: z.record(z.string(), z.string()),
      }),
    )
    .max(2500),
});

const DB_INSERT_BATCH_SIZE = 500;

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { id: rawId } = await context.params;
    const id = validateCampaignId(rawId);
    if (!id) return jsonError("Invalid campaign ID", 400);

    const campaign = await getCampaignSummaryById(id);
    if (!campaign) return jsonError("Campaign not found", 404);

    const body: unknown = await request.json();
    const parsed = ImportChunkSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("Invalid import chunk payload", 400, parsed.error.flatten());
    }

    const { maxRowsPerCampaign } = getLlmConfig();
    const { chunkIndex, rows } = parsed.data;
    const mapping: ColumnMapping =
      (parsed.data.mapping as ColumnMapping | undefined) ?? campaign.columnMapping ?? {};

    for (const row of rows) {
      if (row.rowNumber > maxRowsPerCampaign) {
        return jsonError(
          `CSV exceeds maximum supported row limit (${maxRowsPerCampaign.toLocaleString()})`,
          400,
        );
      }
    }

    const db = getDb();

    if (rows.length > 0) {
      const records: NewLeadRow[] = rows.map((row) => {
        const mapped = extractMappedLeadFields(row.cells, mapping);
        return {
          campaignId: id,
          rowNumber: row.rowNumber,
          raw: row.cells,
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
          status: "imported",
        };
      });

      for (let i = 0; i < records.length; i += DB_INSERT_BATCH_SIZE) {
        const slice = records.slice(i, i + DB_INSERT_BATCH_SIZE);
        await db
          .insert(schema.leads)
          .values(slice)
          .onConflictDoNothing({
            target: [schema.leads.campaignId, schema.leads.rowNumber],
          });
      }
    }

    if (campaign.status === "draft") {
      await db
        .update(schema.campaigns)
        .set({
          status: "importing",
          stage: "import",
          columnMapping: mapping,
          updatedAt: new Date(),
        })
        .where(eq(schema.campaigns.id, id));
    }

    return NextResponse.json({
      chunkIndex,
      received: rows.length,
    });
  } catch (err) {
    console.error("POST /api/campaigns/:id/import error:", err);
    return jsonError("Failed to import CSV chunk", 500);
  }
}
