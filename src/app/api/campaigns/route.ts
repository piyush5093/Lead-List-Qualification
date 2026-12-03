import { NextRequest, NextResponse } from "next/server";
import { desc, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { jsonError } from "@/lib/api-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CreateCampaignSchema = z.object({
  name: z.string().trim().min(1, "Campaign name is required").max(200),
});

export async function GET() {
  try {
    const db = getDb();
    const rows = await db
      .select({
        id: schema.campaigns.id,
        name: schema.campaigns.name,
        status: schema.campaigns.status,
        stage: schema.campaigns.stage,
        totalRowsReceived: schema.campaigns.totalRowsReceived,
        stats: schema.campaigns.stats,
        stageDone: schema.campaigns.stageDone,
        stageTotal: schema.campaigns.stageTotal,
        errorMessage: schema.campaigns.errorMessage,
        createdAt: schema.campaigns.createdAt,
        updatedAt: schema.campaigns.updatedAt,
        completedAt: schema.campaigns.completedAt,
        liveLeadCount: sql<number>`(SELECT count(*)::int FROM leads l WHERE l.campaign_id = ${schema.campaigns.id})`,
      })
      .from(schema.campaigns)
      .orderBy(desc(schema.campaigns.createdAt));

    const items = rows.map((row) => ({
      id: row.id,
      name: row.name,
      status: row.status,
      stage: row.stage,
      leadCount: row.stats?.totalImported ?? row.liveLeadCount ?? row.totalRowsReceived ?? 0,
      qualifiedCount: row.stats?.finalQualified ?? null,
      errorMessage: row.errorMessage,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      completedAt: row.completedAt,
    }));

    return NextResponse.json({ campaigns: items });
  } catch (err) {
    console.error("GET /api/campaigns error:", err);
    return jsonError("Failed to fetch campaigns", 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const body: unknown = await request.json();
    const parsed = CreateCampaignSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("Invalid campaign payload", 400, parsed.error.flatten());
    }

    const db = getDb();
    const [campaign] = await db
      .insert(schema.campaigns)
      .values({
        name: parsed.data.name,
        status: "draft",
        stage: "import",
      })
      .returning({
        id: schema.campaigns.id,
        name: schema.campaigns.name,
        status: schema.campaigns.status,
        stage: schema.campaigns.stage,
        createdAt: schema.campaigns.createdAt,
      });

    return NextResponse.json({ campaign }, { status: 201 });
  } catch (err) {
    console.error("POST /api/campaigns error:", err);
    return jsonError("Failed to create campaign", 500);
  }
}
