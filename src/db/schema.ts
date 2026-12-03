import {
  bigint,
  bigserial,
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "bytea";
  },
});

export type CampaignStatus =
  | "draft"
  | "importing"
  | "queued"
  | "processing"
  | "paused"
  | "completed"
  | "failed";

export type PipelineStage =
  | "import"
  | "clean"
  | "prompts"
  | "company_fit"
  | "title_fit"
  | "finalize";

export type LeadStatus =
  | "imported"
  | "dropped_blank_email"
  | "dropped_malformed_email"
  | "dropped_duplicate_email"
  | "cleaned"
  | "company_no_fit"
  | "company_fit"
  | "title_no_fit"
  | "title_fit"
  | "dropped_personal_email"
  | "dropped_domain_mismatch"
  | "qualified";

export type FitVerdict = "fit" | "no_fit";
export type ScoreJobStatus = "pending" | "done" | "error";

export interface IcpSegment {
  name: string;
  summary: string;
  target_titles: string[];
}

export interface CampaignStats {
  totalImported: number;
  droppedBlank: number;
  droppedMalformed: number;
  droppedDuplicate: number;
  remainingAfterPreprocessing: number;
  companyFit: number;
  companyNoFit: number;
  titleFit: number;
  titleNoFit: number;
  droppedPersonalEmail: number;
  droppedDomainMismatch: number;
  finalQualified: number;
  importErrors: number;
  uniqueCompaniesTotal: number;
  uniqueCompaniesScored: number;
  uniqueCompaniesError: number;
  uniqueTitlesTotal: number;
  uniqueTitlesScored: number;
  uniqueTitlesError: number;
  invariantsValid: boolean;
}

export interface CompanyScoreInput {
  companyKey: string;
  companyName: string | null;
  companyDomain: string | null;
  industry: string | null;
  employeeCount: string | null;
  location: string | null;
  description: string | null;
  otherInfo: Record<string, string>;
}

export type CanonicalLeadField =
  | "email"
  | "first_name"
  | "last_name"
  | "full_name"
  | "job_title"
  | "company_name"
  | "company_domain"
  | "industry"
  | "employee_count"
  | "location"
  | "description";

export type ColumnMapping = Partial<Record<CanonicalLeadField, string | null>>;

export const campaigns = pgTable("campaigns", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  status: text("status").$type<CampaignStatus>().notNull().default("draft"),
  stage: text("stage").$type<PipelineStage>().notNull().default("import"),

  icpFilename: text("icp_filename"),
  icpSize: integer("icp_size"),
  icpMime: text("icp_mime"),
  icpBytes: bytea("icp_bytes"),
  icpText: text("icp_text"),

  csvFilename: text("csv_filename"),
  csvSize: integer("csv_size"),
  detectedHeaders: jsonb("detected_headers").$type<string[]>().notNull().default([]),
  columnMapping: jsonb("column_mapping").$type<ColumnMapping>().notNull().default({}),
  totalRowsReceived: integer("total_rows_received").notNull().default(0),

  icpSummary: text("icp_summary"),
  icpSegments: jsonb("icp_segments").$type<IcpSegment[]>().notNull().default([]),
  companyFitPrompt: text("company_fit_prompt"),
  titleFitPrompt: text("title_fit_prompt"),
  originalCompanyFitPrompt: text("original_company_fit_prompt"),
  originalTitleFitPrompt: text("original_title_fit_prompt"),
  promptsStale: boolean("prompts_stale").notNull().default(false),
  usedCompanyFitPrompt: text("used_company_fit_prompt"),
  usedTitleFitPrompt: text("used_title_fit_prompt"),

  stats: jsonb("stats").$type<CampaignStats | null>(),
  stageDone: integer("stage_done").notNull().default(0),
  stageTotal: integer("stage_total").notNull().default(0),
  cleanCursorRow: integer("clean_cursor_row").notNull().default(0),
  cleanDedupeDone: boolean("clean_dedupe_done").notNull().default(false),
  finalizeCursorId: bigint("finalize_cursor_id", { mode: "number" }).notNull().default(0),

  pauseRequested: boolean("pause_requested").notNull().default(false),
  leaseOwner: text("lease_owner"),
  leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
  errorMessage: text("error_message"),

  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
});

export const leads = pgTable(
  "leads",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    rowNumber: integer("row_number").notNull(),
    raw: jsonb("raw").$type<Record<string, string>>().notNull(),

    email: text("email"),
    firstName: text("first_name"),
    lastName: text("last_name"),
    fullName: text("full_name"),
    jobTitle: text("job_title"),
    companyName: text("company_name"),
    companyDomain: text("company_domain"),
    industry: text("industry"),
    employeeCount: text("employee_count"),
    location: text("location"),
    description: text("description"),

    emailNorm: text("email_norm"),
    emailDomain: text("email_domain"),
    companyKey: text("company_key"),
    titleKey: text("title_key"),

    firstNameClean: text("first_name_clean"),
    lastNameClean: text("last_name_clean"),
    companyNameClean: text("company_name_clean"),

    companyFit: text("company_fit").$type<FitVerdict | null>(),
    companyFitReason: text("company_fit_reason"),
    matchedSegment: text("matched_segment"),
    titleFit: text("title_fit").$type<FitVerdict | null>(),
    titleFitReason: text("title_fit_reason"),

    status: text("status").$type<LeadStatus>().notNull().default("imported"),
    dropReason: text("drop_reason"),
  },
  (t) => [
    uniqueIndex("leads_campaign_row_uidx").on(t.campaignId, t.rowNumber),
    index("leads_campaign_status_id_idx").on(t.campaignId, t.status, t.id),
    index("leads_campaign_email_norm_idx").on(t.campaignId, t.emailNorm),
    index("leads_campaign_company_key_idx").on(t.campaignId, t.companyKey),
    index("leads_campaign_title_key_idx").on(t.campaignId, t.titleKey),
    index("leads_campaign_company_fit_idx").on(t.campaignId, t.companyFit),
    index("leads_campaign_title_fit_idx").on(t.campaignId, t.titleFit),
    index("leads_campaign_id_cursor_idx").on(t.campaignId, t.id),
  ],
);

export const companyScores = pgTable(
  "company_scores",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    companyKey: text("company_key").notNull(),
    sampleInput: jsonb("sample_input").$type<CompanyScoreInput>().notNull(),
    fit: text("fit").$type<FitVerdict | null>(),
    reason: text("reason"),
    matchedSegment: text("matched_segment"),
    status: text("status").$type<ScoreJobStatus>().notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    error: text("error"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("company_scores_campaign_key_uidx").on(t.campaignId, t.companyKey),
    index("company_scores_campaign_status_idx").on(t.campaignId, t.status),
  ],
);

export const titleScores = pgTable(
  "title_scores",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    titleKey: text("title_key").notNull(),
    segment: text("segment").notNull().default(""),
    sampleTitle: text("sample_title").notNull(),
    fit: text("fit").$type<FitVerdict | null>(),
    reason: text("reason"),
    status: text("status").$type<ScoreJobStatus>().notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    error: text("error"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("title_scores_campaign_title_seg_uidx").on(t.campaignId, t.titleKey, t.segment),
    index("title_scores_campaign_status_idx").on(t.campaignId, t.status),
  ],
);

export const importErrors = pgTable(
  "import_errors",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    rowNumber: integer("row_number").notNull(),
    message: text("message").notNull(),
    rawSnippet: text("raw_snippet"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("import_errors_campaign_row_idx").on(t.campaignId, t.rowNumber)],
);

export type CampaignRow = typeof campaigns.$inferSelect;
export type NewCampaignRow = typeof campaigns.$inferInsert;
export type LeadRow = typeof leads.$inferSelect;
export type NewLeadRow = typeof leads.$inferInsert;
export type CompanyScoreRow = typeof companyScores.$inferSelect;
export type TitleScoreRow = typeof titleScores.$inferSelect;
export type ImportErrorRow = typeof importErrors.$inferSelect;
