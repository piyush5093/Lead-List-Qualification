import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { getDb, schema, type CampaignRow } from "@/db";

export const DEFAULT_LEASE_TTL_MS = 90_000;

export function createLeaseOwner(): string {
  return `worker-${process.pid}-${randomUUID().slice(0, 8)}`;
}

export async function acquireCampaignLease(
  campaignId: string,
  ownerId: string,
  ttlMs = DEFAULT_LEASE_TTL_MS,
): Promise<CampaignRow | null> {
  const db = getDb();
  const expiresAt = new Date(Date.now() + ttlMs);

  const rows = await db
    .update(schema.campaigns)
    .set({
      leaseOwner: ownerId,
      leaseExpiresAt: expiresAt,
      status: "processing",
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(schema.campaigns.id, campaignId),
        sql`${schema.campaigns.status} IN ('queued', 'processing')`,
        sql`(${schema.campaigns.leaseOwner} IS NULL OR ${schema.campaigns.leaseExpiresAt} IS NULL OR ${schema.campaigns.leaseExpiresAt} < NOW() OR ${schema.campaigns.leaseOwner} = ${ownerId})`,
      ),
    )
    .returning();

  return rows[0] ?? null;
}

export async function heartbeatCampaignLease(
  campaignId: string,
  ownerId: string,
  ttlMs = DEFAULT_LEASE_TTL_MS,
): Promise<boolean> {
  const db = getDb();
  const expiresAt = new Date(Date.now() + ttlMs);
  const rows = await db
    .update(schema.campaigns)
    .set({
      leaseExpiresAt: expiresAt,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(schema.campaigns.id, campaignId),
        eq(schema.campaigns.leaseOwner, ownerId),
      ),
    )
    .returning({ pauseRequested: schema.campaigns.pauseRequested });

  return rows[0]?.pauseRequested ?? false;
}

export async function releaseCampaignLease(
  campaignId: string,
  ownerId: string,
): Promise<void> {
  const db = getDb();
  await db
    .update(schema.campaigns)
    .set({
      leaseOwner: null,
      leaseExpiresAt: null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(schema.campaigns.id, campaignId),
        eq(schema.campaigns.leaseOwner, ownerId),
      ),
    );
}

export async function isPauseRequested(campaignId: string): Promise<boolean> {
  const db = getDb();
  const rows = await db
    .select({ pauseRequested: schema.campaigns.pauseRequested })
    .from(schema.campaigns)
    .where(eq(schema.campaigns.id, campaignId))
    .limit(1);

  return rows[0]?.pauseRequested ?? false;
}
