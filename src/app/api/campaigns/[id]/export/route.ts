import { NextRequest } from "next/server";
import { and, asc, eq, gt } from "drizzle-orm";
import { getDb, schema } from "@/db";
import {
  getCampaignSummaryById,
  jsonError,
  validateCampaignId,
} from "@/lib/api-helpers";
import {
  buildExportFilename,
  buildExportHeaders,
  buildQualifiedCsvRowCells,
  formatCsvRow,
  UTF8_BOM,
} from "@/lib/rules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EXPORT_KEYSET_BATCH = 1000;

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { id: rawId } = await context.params;
    const id = validateCampaignId(rawId);
    if (!id) return jsonError("Invalid campaign ID", 400);

    const campaign = await getCampaignSummaryById(id);
    if (!campaign) return jsonError("Campaign not found", 404);

    const db = getDb();
    const encoder = new TextEncoder();
    const filename = buildExportFilename(campaign.name);
    const detectedHeaders = campaign.detectedHeaders ?? [];
    const mapping = campaign.columnMapping ?? {};

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          let lastId = 0;
          let headerWritten = false;
          let baseHeaders = [...detectedHeaders];

          if (baseHeaders.length > 0) {
            const headersRow = formatCsvRow(buildExportHeaders(baseHeaders));
            controller.enqueue(encoder.encode(UTF8_BOM + headersRow));
            headerWritten = true;
          }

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
                and(
                  eq(schema.leads.campaignId, id),
                  eq(schema.leads.status, "qualified"),
                  gt(schema.leads.id, lastId),
                ),
              )
              .orderBy(asc(schema.leads.id))
              .limit(EXPORT_KEYSET_BATCH);

            if (batch.length === 0) {
              if (!headerWritten) {
                const headersRow = formatCsvRow(buildExportHeaders([]));
                controller.enqueue(encoder.encode(UTF8_BOM + headersRow));
                headerWritten = true;
              }
              break;
            }

            if (!headerWritten) {
              baseHeaders = Object.keys(batch[0]?.raw ?? {});
              const headersRow = formatCsvRow(buildExportHeaders(baseHeaders));
              controller.enqueue(encoder.encode(UTF8_BOM + headersRow));
              headerWritten = true;
            }

            let chunkText = "";
            for (const lead of batch) {
              chunkText += formatCsvRow(
                buildQualifiedCsvRowCells(baseHeaders, lead, mapping),
              );
            }
            controller.enqueue(encoder.encode(chunkText));
            lastId = batch[batch.length - 1]?.id ?? lastId;
          }

          controller.close();
        } catch (err) {
          controller.error(err);
        }
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("GET /api/campaigns/:id/export error:", err);
    return jsonError("Failed to export qualified leads", 500);
  }
}
