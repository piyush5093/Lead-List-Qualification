import { NextRequest, NextResponse } from "next/server";
import { and, asc, eq, isNull, sql, type SQL } from "drizzle-orm";
import { getDb, schema, type LeadStatus } from "@/db";
import {
  getCampaignSummaryById,
  jsonError,
  validateCampaignId,
} from "@/lib/api-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID_STATUSES = new Set<LeadStatus>([
  "imported",
  "dropped_blank_email",
  "dropped_malformed_email",
  "dropped_duplicate_email",
  "cleaned",
  "company_no_fit",
  "company_fit",
  "title_no_fit",
  "title_fit",
  "dropped_personal_email",
  "dropped_domain_mismatch",
  "qualified",
]);

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const { id: rawId } = await context.params;
    const id = validateCampaignId(rawId);
    if (!id) return jsonError("Invalid campaign ID", 400);

    const campaign = await getCampaignSummaryById(id);
    if (!campaign) return jsonError("Campaign not found", 404);

    const sp = request.nextUrl.searchParams;
    const page = Math.max(1, Number.parseInt(sp.get("page") ?? "1", 10) || 1);
    const pageSize = Math.min(
      200,
      Math.max(1, Number.parseInt(sp.get("pageSize") ?? "50", 10) || 50),
    );
    const companyFit = sp.get("companyFit") ?? "all";
    const titleFit = sp.get("titleFit") ?? "all";
    const status = sp.get("status") ?? "all";
    const q = (sp.get("q") ?? "").trim().toLowerCase();

    const conditions: SQL[] = [eq(schema.leads.campaignId, id)];

    if (companyFit === "fit" || companyFit === "no_fit") {
      conditions.push(eq(schema.leads.companyFit, companyFit));
    } else if (companyFit === "none") {
      conditions.push(isNull(schema.leads.companyFit));
    }

    if (titleFit === "fit" || titleFit === "no_fit") {
      conditions.push(eq(schema.leads.titleFit, titleFit));
    } else if (titleFit === "none") {
      conditions.push(isNull(schema.leads.titleFit));
    }

    if (status !== "all" && VALID_STATUSES.has(status as LeadStatus)) {
      conditions.push(eq(schema.leads.status, status as LeadStatus));
    }

    if (q) {
      conditions.push(
        sql`(COALESCE(${schema.leads.emailNorm}, LOWER(${schema.leads.email}), '') LIKE ${`%${q}%`})`,
      );
    }

    const whereExpr = and(...conditions);
    const offset = (page - 1) * pageSize;
    const db = getDb();

    const [rows, countRes] = await Promise.all([
      db
        .select({
          id: schema.leads.id,
          rowNumber: schema.leads.rowNumber,
          email: schema.leads.email,
          emailNorm: schema.leads.emailNorm,
          firstName: schema.leads.firstName,
          firstNameClean: schema.leads.firstNameClean,
          lastName: schema.leads.lastName,
          lastNameClean: schema.leads.lastNameClean,
          jobTitle: schema.leads.jobTitle,
          companyName: schema.leads.companyName,
          companyNameClean: schema.leads.companyNameClean,
          companyDomain: schema.leads.companyDomain,
          companyFit: schema.leads.companyFit,
          companyFitReason: schema.leads.companyFitReason,
          matchedSegment: schema.leads.matchedSegment,
          titleFit: schema.leads.titleFit,
          titleFitReason: schema.leads.titleFitReason,
          status: schema.leads.status,
          dropReason: schema.leads.dropReason,
        })
        .from(schema.leads)
        .where(whereExpr)
        .orderBy(asc(schema.leads.rowNumber), asc(schema.leads.id))
        .limit(pageSize)
        .offset(offset),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(schema.leads)
        .where(whereExpr),
    ]);

    const total = Number(countRes[0]?.count ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    const leads = rows.map((r) => ({
      id: r.id,
      rowNumber: r.rowNumber,
      email: r.emailNorm ?? r.email ?? "",
      firstName: r.firstNameClean ?? r.firstName ?? "",
      rawFirstName: r.firstName ?? "",
      lastName: r.lastNameClean ?? r.lastName ?? "",
      jobTitle: r.jobTitle ?? "",
      companyName: r.companyNameClean ?? r.companyName ?? "",
      rawCompanyName: r.companyName ?? "",
      companyDomain: r.companyDomain ?? "",
      companyFit: r.companyFit,
      companyFitReason: r.companyFitReason,
      matchedSegment: r.matchedSegment,
      titleFit: r.titleFit,
      titleFitReason: r.titleFitReason,
      status: r.status,
      dropReason: r.dropReason,
    }));

    return NextResponse.json({
      leads,
      total,
      page,
      pageSize,
      totalPages,
    });
  } catch (err) {
    console.error("GET /api/campaigns/:id/leads error:", err);
    return jsonError("Failed to fetch campaign leads", 500);
  }
}
