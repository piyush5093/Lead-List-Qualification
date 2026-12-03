import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";

const UuidSchema = z.string().uuid();

export function jsonError(
  message: string,
  status = 400,
  details?: unknown,
): NextResponse {
  return NextResponse.json(
    details !== undefined ? { error: message, details } : { error: message },
    { status },
  );
}

export function validateCampaignId(rawId: string): string | null {
  const parsed = UuidSchema.safeParse(rawId);
  return parsed.success ? parsed.data : null;
}

export async function getCampaignSummaryById(id: string) {
  const db = getDb();
  const rows = await db
    .select({
      id: schema.campaigns.id,
      name: schema.campaigns.name,
      status: schema.campaigns.status,
      stage: schema.campaigns.stage,
      icpFilename: schema.campaigns.icpFilename,
      icpSize: schema.campaigns.icpSize,
      icpMime: schema.campaigns.icpMime,
      icpText: schema.campaigns.icpText,
      csvFilename: schema.campaigns.csvFilename,
      csvSize: schema.campaigns.csvSize,
      detectedHeaders: schema.campaigns.detectedHeaders,
      columnMapping: schema.campaigns.columnMapping,
      totalRowsReceived: schema.campaigns.totalRowsReceived,
      icpSummary: schema.campaigns.icpSummary,
      icpSegments: schema.campaigns.icpSegments,
      companyFitPrompt: schema.campaigns.companyFitPrompt,
      titleFitPrompt: schema.campaigns.titleFitPrompt,
      originalCompanyFitPrompt: schema.campaigns.originalCompanyFitPrompt,
      originalTitleFitPrompt: schema.campaigns.originalTitleFitPrompt,
      promptsStale: schema.campaigns.promptsStale,
      usedCompanyFitPrompt: schema.campaigns.usedCompanyFitPrompt,
      usedTitleFitPrompt: schema.campaigns.usedTitleFitPrompt,
      stats: schema.campaigns.stats,
      stageDone: schema.campaigns.stageDone,
      stageTotal: schema.campaigns.stageTotal,
      cleanCursorRow: schema.campaigns.cleanCursorRow,
      cleanDedupeDone: schema.campaigns.cleanDedupeDone,
      finalizeCursorId: schema.campaigns.finalizeCursorId,
      pauseRequested: schema.campaigns.pauseRequested,
      leaseOwner: schema.campaigns.leaseOwner,
      leaseExpiresAt: schema.campaigns.leaseExpiresAt,
      errorMessage: schema.campaigns.errorMessage,
      createdAt: schema.campaigns.createdAt,
      updatedAt: schema.campaigns.updatedAt,
      completedAt: schema.campaigns.completedAt,
    })
    .from(schema.campaigns)
    .where(eq(schema.campaigns.id, id))
    .limit(1);

  return rows[0] ?? null;
}
