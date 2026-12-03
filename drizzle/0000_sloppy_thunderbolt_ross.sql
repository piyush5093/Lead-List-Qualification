CREATE TABLE "campaigns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"stage" text DEFAULT 'import' NOT NULL,
	"icp_filename" text,
	"icp_size" integer,
	"icp_mime" text,
	"icp_bytes" "bytea",
	"icp_text" text,
	"csv_filename" text,
	"csv_size" integer,
	"detected_headers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"column_mapping" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"total_rows_received" integer DEFAULT 0 NOT NULL,
	"icp_summary" text,
	"icp_segments" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"company_fit_prompt" text,
	"title_fit_prompt" text,
	"original_company_fit_prompt" text,
	"original_title_fit_prompt" text,
	"prompts_stale" boolean DEFAULT false NOT NULL,
	"used_company_fit_prompt" text,
	"used_title_fit_prompt" text,
	"stats" jsonb,
	"stage_done" integer DEFAULT 0 NOT NULL,
	"stage_total" integer DEFAULT 0 NOT NULL,
	"clean_cursor_row" integer DEFAULT 0 NOT NULL,
	"clean_dedupe_done" boolean DEFAULT false NOT NULL,
	"finalize_cursor_id" bigint DEFAULT 0 NOT NULL,
	"pause_requested" boolean DEFAULT false NOT NULL,
	"lease_owner" text,
	"lease_expires_at" timestamp with time zone,
	"error_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "company_scores" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"campaign_id" uuid NOT NULL,
	"company_key" text NOT NULL,
	"sample_input" jsonb NOT NULL,
	"fit" text,
	"reason" text,
	"matched_segment" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"error" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "import_errors" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"campaign_id" uuid NOT NULL,
	"row_number" integer NOT NULL,
	"message" text NOT NULL,
	"raw_snippet" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "leads" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"campaign_id" uuid NOT NULL,
	"row_number" integer NOT NULL,
	"raw" jsonb NOT NULL,
	"email" text,
	"first_name" text,
	"last_name" text,
	"full_name" text,
	"job_title" text,
	"company_name" text,
	"company_domain" text,
	"industry" text,
	"employee_count" text,
	"location" text,
	"description" text,
	"email_norm" text,
	"email_domain" text,
	"company_key" text,
	"title_key" text,
	"first_name_clean" text,
	"last_name_clean" text,
	"company_name_clean" text,
	"company_fit" text,
	"company_fit_reason" text,
	"matched_segment" text,
	"title_fit" text,
	"title_fit_reason" text,
	"status" text DEFAULT 'imported' NOT NULL,
	"drop_reason" text
);
--> statement-breakpoint
CREATE TABLE "title_scores" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"campaign_id" uuid NOT NULL,
	"title_key" text NOT NULL,
	"segment" text DEFAULT '' NOT NULL,
	"sample_title" text NOT NULL,
	"fit" text,
	"reason" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"error" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "company_scores" ADD CONSTRAINT "company_scores_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_errors" ADD CONSTRAINT "import_errors_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "title_scores" ADD CONSTRAINT "title_scores_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "company_scores_campaign_key_uidx" ON "company_scores" USING btree ("campaign_id","company_key");--> statement-breakpoint
CREATE INDEX "company_scores_campaign_status_idx" ON "company_scores" USING btree ("campaign_id","status");--> statement-breakpoint
CREATE INDEX "import_errors_campaign_row_idx" ON "import_errors" USING btree ("campaign_id","row_number");--> statement-breakpoint
CREATE UNIQUE INDEX "leads_campaign_row_uidx" ON "leads" USING btree ("campaign_id","row_number");--> statement-breakpoint
CREATE INDEX "leads_campaign_status_id_idx" ON "leads" USING btree ("campaign_id","status","id");--> statement-breakpoint
CREATE INDEX "leads_campaign_email_norm_idx" ON "leads" USING btree ("campaign_id","email_norm");--> statement-breakpoint
CREATE INDEX "leads_campaign_company_key_idx" ON "leads" USING btree ("campaign_id","company_key");--> statement-breakpoint
CREATE INDEX "leads_campaign_title_key_idx" ON "leads" USING btree ("campaign_id","title_key");--> statement-breakpoint
CREATE INDEX "leads_campaign_company_fit_idx" ON "leads" USING btree ("campaign_id","company_fit");--> statement-breakpoint
CREATE INDEX "leads_campaign_title_fit_idx" ON "leads" USING btree ("campaign_id","title_fit");--> statement-breakpoint
CREATE INDEX "leads_campaign_id_cursor_idx" ON "leads" USING btree ("campaign_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "title_scores_campaign_title_seg_uidx" ON "title_scores" USING btree ("campaign_id","title_key","segment");--> statement-breakpoint
CREATE INDEX "title_scores_campaign_status_idx" ON "title_scores" USING btree ("campaign_id","status");