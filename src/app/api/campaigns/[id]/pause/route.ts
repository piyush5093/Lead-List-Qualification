import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import {
  getCampaignSummaryById,
  jsonError,
  validateCampaignId,
} from "@/lib/api-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(_request: NextRequest, context: RouteContext) {
  try {
    const { id: rawId } = await context.params;
    const id = validateCampaignId(rawId);
    if (!id) return jsonError("Invalid campaign ID", 400);

    const campaign = await getCampaignSummaryById(id);
    if (!campaign) return jsonError("Campaign not found", 404);

    if (campaign.status === "completed") {
      return jsonError("Completed campaign cannot be paused", 400);
    }

    const db = getDb();
    const hasActiveLease =
      Boolean(campaign.leaseOwner) &&
      Boolean(campaign.leaseExpiresAt) &&
      campaign.leaseExpiresAt!.getTime() > Date.now();

    await db
      .update(schema.campaigns)
      .set({
        pauseRequested: true,
        ...(hasActiveLease ? {} : { status: "paused", leaseOwner: null, leaseExpiresAt: null }),
        updatedAt: new Date(),
      })
      .where(eq(schema.campaigns.id, id));

    const updated = await getCampaignSummaryById(id);
    return NextResponse.json({ campaign: updated });
  } catch (err) {
    console.error("POST /api/campaigns/:id/pause error:", err);
    return jsonError("Failed to pause campaign", 500);
  }
}
