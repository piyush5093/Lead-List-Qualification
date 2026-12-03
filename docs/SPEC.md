# Roister Lead List Qualification — Specification

> Source of truth alongside the assignment PDF (`docs/assignment/`). Secrets omitted.

You are a senior full-stack TypeScript engineer. Build the complete application described below, end to end, correctly and production-quality. This is a hiring assignment that will be graded by (a) reading the code and README, (b) running the deployed app on a small and a much larger CSV, and (c) checking every rule exactly. Accuracy of the business rules, a working UI that matches the wireframe, and scalability matter most.

## 0. OPERATING RULES
- Work autonomously. Do not ask questions unless truly blocked (missing secret, git auth failure). For any ambiguity, choose the most reasonable interpretation, implement it, and record it in `docs/DECISIONS.md` (decision + reason).
- First save this whole prompt as `docs/SPEC.md` in the repo. It is the source of truth together with the assignment PDF. At the start of every phase, re-read the relevant parts of `docs/SPEC.md`.
- Start by writing a short implementation plan and a task list, then execute it phase by phase (Section 14).
- After every phase: run typecheck, lint and tests, fix failures, then git add, commit with a Conventional Commit message, and git push origin main. Make small, meaningful commits (aim for 25–40 total). Never one giant commit.
- No placeholders, TODOs, hardcoded demo numbers or fake data in the final app. Every number in the UI comes from the database. The only allowed fake is a deterministic mock LLM provider used for tests and offline development.
- Never commit secrets. `.env*` (except `.env.example`) must be in `.gitignore`. Do not commit the sample leads CSV (the repo is public); add it to `.gitignore` and keep it only locally in `docs/assignment/`.
- If the real CSV/ICP/wireframe differs from what this prompt assumes, follow the real files and note it in `docs/DECISIONS.md`.
- If you have a browser tool, run the app and visually compare each screen with the wireframe and take screenshots to verify. Do not claim something works without running it.
- If git push fails because of auth, stop and tell the user exactly what failed. Do not try workarounds.

## 1. STEP 0 — DISCOVER
- List the project folder. Find: the assignment PDF, the sample leads CSV, the ICP PDF, the UI wireframe. Move them into `docs/assignment/`.
- Read the assignment PDF fully. Look at the wireframe image carefully (6 screens).
- Inspect the sample CSV: headers, delimiter, encoding/BOM, row count, empty cells, weird values, duplicate emails, malformed emails, personal emails, names with prefixes/emoji, company names with suffixes/headlines, employee-count formats, domain/website formats. Write the findings to `docs/DATA_NOTES.md`.
- Read the ICP PDF fully. Write a short summary to `docs/ICP_NOTES.md`: target industries, employee-size range, geography, other criteria, exclusions, target job titles/personas. Check if the ICP defines several segments (for example different company types with different target titles). This changes the design (see Section 7.4 and 7.5).
- Only then write the plan.

## 2. PRODUCT SUMMARY
"roister" is an outbound sales platform. This app is the lead qualification and data-cleaning pipeline. A user creates a campaign by uploading a leads CSV and an ICP PDF (Ideal Customer Profile). The app cleans the list, auto-generates two editable LLM prompts from the ICP (company-fit and title-fit), runs company fit, then title fit on company-fit leads, then post-fit data checks, saves the final qualified list in PostgreSQL, shows it in the UI together with the prompts used, and exports it as CSV. It must handle thousands of leads (design for 100k, test with 30k+) and stay fast.

## 3. HARD REQUIREMENTS
- **R1** Inputs: leads CSV + ICP PDF per campaign. Sample CSV for development; grader will use a larger CSV with the same structure.
- **R2** Workflow order: create campaign → import CSV + upload ICP PDF → preprocessing checks → generate company-fit and title-fit prompts from ICP → company fit → title fit (only on company-fit leads) → post-fit data checks → save final qualified list → export CSV.
- **R3** Preprocessing: remove blank emails, malformed emails, duplicate emails. If a CSV row cannot be parsed during import, record the error and continue with the rest.
- **R4** Prompts: company-fit prompt and title-fit prompt are auto-generated from the ICP and are editable in the app.
- **R5** Company fit: fit/no_fit using company description, industry, employee count, location and other relevant info against the ICP and segment details. Only fit companies move forward.
- **R6** Title fit: fit/no_fit for the job title using the title-fit prompt. Only fit leads move forward.
- **R7** Post-fit checks: (a) drop personal email addresses, (b) drop email-domain/company mismatch, (c) clean person names and company names.
- **R8** Final list: qualified = company fit AND title fit AND all data checks passed. Saved in the database. Viewable in-app together with the company-fit and title-fit prompts used. Downloadable as CSV.
- **R9** Reporting: show progress per campaign while it moves through the pipeline, and a summary containing all of: total imported, dropped blank, dropped malformed, dropped duplicate, remaining after preprocessing, company fit / no-fit counts, title fit / no-fit counts, dropped personal email, dropped domain mismatch, final qualified.
- **R10** Scalability: large CSVs (thousands to tens of thousands of rows) must be fast and must never time out or run out of memory.
- **R11** Stack: TypeScript everywhere; React or Next.js frontend; Node.js backend; PostgreSQL on Neon; any chat-model LLM API.
- **R12** Deployment: public URL, fully functional (CSV + ICP upload, processing, campaign management, CSV export), stays up during evaluation.
- **R13** Repo deliverables: public GitHub repo with `README.md` (short architecture explanation + how it handles large datasets), `.env.example`, clear local-run instructions.
- **R14** Nice-to-have (implement both): stop and resume a processing job; recover interrupted jobs from the last completed batch.

## 4. TECH STACK AND ARCHITECTURE DECISIONS
- Next.js (App Router, latest stable) + React + TypeScript strict, Tailwind CSS for styling, Node runtime for all API routes (not Edge).
- PostgreSQL on Neon with Drizzle ORM + drizzle-kit migrations (commit the migrations). Use the Neon serverless driver or `pg` with the pooled URL; verify real connectivity in Phase 1 with a script. Use `DATABASE_URL_UNPOOLED` for migrations.
- Libraries: `zod` (validation), `papaparse` (CSV, in the browser), `tldts` (registrable domain parsing), `p-limit` (concurrency), `openai` SDK pointed at any OpenAI-compatible base URL, a serverless-safe PDF text extractor (`unpdf`; `pdf-parse` fallback), `vitest` (tests), ESLint.
- LLM layer is provider-agnostic. Env: `LLM_PROVIDER` (`openai-compatible` | `mock`), `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`. Do not hardcode a model name in code; put an example in `.env.example` and the README (Gemini via its OpenAI-compatible endpoint is the default example). Temperature 0.
- Resumable ticks architecture for serverless (`maxDuration = 60`, ~4.5 MB body limit):
  - Never process a whole campaign inside one HTTP request.
  - Never upload the whole CSV in one request. Browser parses CSV with PapaParse (streaming, worker mode) and sends rows in chunks of ~1,000. Chunks are idempotent (`unique (campaign_id, row_number)`), upload up to 3 chunks in parallel with upload progress.
  - ICP PDF uploaded as multipart (limit 4 MB, `application/pdf` only), extract text server-side, store text and file bytes.
  - `POST /api/campaigns/:id/tick` processes batches within `TICK_BUDGET_MS` (default 45000), saves checkpoint after every batch, returns progress.
  - Lease on campaign (`lease_owner`, `lease_expires_at`, heartbeat each batch, 90 s lease) prevents concurrent processing and enables recovery when expired.
  - Provide `npm run worker -- <campaignId>` calling the same shared `runTick(campaignId, budgetMs)`.
  - Set-based SQL wherever possible; bulk inserts in chunks watching the 65,535 bind-parameter limit; proper indexes.
  - Deduplicate LLM work: score each unique company once and each unique job title once, batch many items per LLM call, limited concurrency, exponential backoff + jitter on 429/5xx, persist results.
  - No in-memory state between requests.

## 5. DATA MODEL
- `campaigns`: id (uuid), name, status (`draft`, `importing`, `queued`, `processing`, `paused`, `completed`, `failed`), stage (`import`, `clean`, `prompts`, `company_fit`, `title_fit`, `finalize`), ICP filename/size/mime/bytes (`bytea`) / extracted text, CSV filename/size, detected headers, column mapping (`jsonb`), total rows received, `company_fit_prompt`, `title_fit_prompt`, originally generated versions of both, `prompts_stale` flag, snapshot of prompts used for last run, `stats` (`jsonb`), per-stage progress counters (`done`/`total`), `cancel_requested`/pause flag, lease fields, error message, `created_at`, `updated_at`, `completed_at`.
- `leads`: id (bigserial), `campaign_id`, `row_number`, `raw` (`jsonb`), mapped columns (`email`, `first_name`, `last_name`, `full_name`, `job_title`, `company_name`, `company_domain`, `industry`, `employee_count`, `location`, `description`), normalized helpers (`email_norm`, `email_domain`, `company_key`, `title_key`), cleaned outputs (`first_name_clean`, `last_name_clean`, `company_name_clean`), `company_fit` (`fit`|`no_fit`|null), `title_fit`, `company_fit_reason`, `title_fit_reason`, `status`, `drop_reason`.
- Lead status values: `imported`, `dropped_blank_email`, `dropped_malformed_email`, `dropped_duplicate_email`, `cleaned`, `company_no_fit`, `company_fit`, `title_no_fit`, `title_fit`, `dropped_personal_email`, `dropped_domain_mismatch`, `qualified`.
- `company_scores`: `(campaign_id, company_key)` unique, representative input snapshot, `fit`, `reason`, `matched_segment` (nullable), `status` (`pending`|`done`|`error`), `attempts`, `error`.
- `title_scores`: `(campaign_id, title_key [+ segment if applicable])` unique, `fit`, `reason`, `status`, `attempts`, `error`.
- `import_errors`: `campaign_id`, `row_number`, `message`, short `raw_snippet`.
- Indexes: `leads (campaign_id, row_number)` unique, `(campaign_id, status)`, `(campaign_id, email_norm)`, `(campaign_id, company_key)`, `(campaign_id, title_key)`, plus filter indexes. `ON DELETE CASCADE` from campaigns.

## 6. PIPELINE ENGINE
- `import` — rows arrive in chunks. `POST /api/campaigns/:id/import/complete` receives mapping, total rows, parse errors. Empty lines skipped silently; unparseable rows recorded in `import_errors`.
- `clean` — keyset batches (~5,000 rows): blank email → `dropped_blank_email`; malformed email → `dropped_malformed_email`; compute normalized helpers; SQL window function deduplicates `email_norm` keeping lowest `row_number` and marking later ones `dropped_duplicate_email`. Remaining become `cleaned`.
- `prompts` — generate both prompts from ICP text if absent; skip if existing and not stale.
- `company_fit` — unique `company_scores` worklist from `cleaned` leads, batch score pending items, set-based SQL update on `leads`.
- `title_fit` — same pattern on `company_fit` leads.
- `finalize` — on `title_fit` leads: personal email check → domain match check → name cleaning → mark `qualified`. Compute & cache stats. Mark campaign `completed`. Save prompts used snapshot.
- Pause / resume / recover / re-run / retry-failed; never silently turn failed batches into `no_fit`; campaign cannot complete with unresolved errors.
- Progress % weighted by stage (`import` 10, `clean` 10, `prompts` 5, `company_fit` 35, `title_fit` 30, `finalize` 10).

## 7. BUSINESS RULES
### 7.1 Column mapping
Auto-map normalized headers (`lowercase`, strip non-alphanumerics) via alias lists (`email`, `first_name`, `last_name`, `full_name`, `job_title`, `company_name`, `company_domain`, `industry`, `employee_count`, `location`, `description`). Keep all unmapped columns in `raw`. Block with clear error if no email column found.

### 7.2 Preprocessing
- Blank email: empty or whitespace only.
- Malformed email: trim first. Invalid if not exactly one `@`, contains spaces/commas/semicolons/angle brackets, local empty / >64 / starts or ends with `.` / `..`, domain <2 labels / label >63 / label starts or ends with `-` / TLD <2 chars / total >254.
- Duplicate: compare trimmed lower-cased valid emails; keep lowest row number. Export emails lower-cased.

### 7.3 Prompt generation
See Section 8.

### 7.4 Company fit
- Unit = unique `company_key` = normalized company domain if present, else normalized company name.
- LLM input: name, domain, industry, employee count, location, description (~700 chars), useful other info; drop empty fields.
- Output: `fit` or `no_fit`, short reason (~20 words max), `matched_segment` (nullable). If impossible to judge from missing info, `no_fit`.

### 7.5 Title fit
- Only `company_fit` leads scored.
- Unit = unique normalized job title (or title + segment if multi-segment ICP).
- Blank job title → `no_fit`.
- Output: `fit` / `no_fit` + short reason.

### 7.6 Post-fit data checks (ordered; one drop bucket per lead)
- **A. Personal email**: drop `gmail.com`, `googlemail.com`, `yahoo.com`, `ymail.com`, `hotmail.com`, `outlook.com`, `live.com`, `msn.com`, `icloud.com`, `me.com`, `aol.com`, `protonmail.com`, `proton.me`, UNLESS company domain equals the email provider domain.
- **B. Email domain matches company**: compare registrable domain label without TLD/public suffix (`tldts`), ignoring case, `www.`, protocol, paths, hyphens. Subdomains and different TLDs match. Parse URLs first. Fallback to normalized company name only when no company domain exists.
- **C. Name cleaning**:
  - First name prefixes: `Dr`, `Prof`, `Professor`, `Mr`, `Mrs`, `Ms`, `Miss`, `Sir` (case-insensitive, optional period, whole tokens only, handle `Dr.John` and repeated prefixes). Remove emoji/symbols (keep Unicode letters, combining marks, space, `-`, `'`, `.`). Also remove symbols from last name. If prefix or symbol removed AND >1 word remains, keep only first word; else keep as-is. Derive from `full_name` if `first_name` empty.
  - Company names: repeatedly strip trailing legal suffixes (`Ltd`, `Limited`, `Pte Ltd`, `Pvt Ltd`, `Private Limited`, `Co Ltd`, `Co`, `Inc`, `Incorporated`, `Corp`, `Corporation`, `LLC`, `L.L.C.`, `LLP`, `LP`, `PLC`, `GmbH`, `AG`, `S.A.`, `SAS`, `SARL`, `B.V.`, `N.V.`, `Pty Ltd`, `Sdn Bhd`, `K.K.`, etc.), handle headlines after spaced `-`, `–`, `—`, `|`, `•`, handle parenthetical brands (`TFWW, Inc (TForce Worldwide)` → `TForce Worldwide`), remove decorative symbols while keeping `& + . ' -` and alphanumerics.

### 7.7 Final qualification and export
- `qualified` = `company_fit` AND `title_fit` AND passed A and B (with names cleaned).
- Streaming CSV export with keyset pagination, all original columns in original order (replacing first name, last name, company name with cleaned values, email lower-cased) + `company_fit` and `title_fit` appended. Valid CSV quoting, UTF-8 BOM, filename `<campaign-name>-qualified-leads.csv`.

### 7.8 Funnel invariants
- `imported = blank + malformed + duplicate + remaining`
- `remaining = company_fit + company_no_fit`
- `company_fit = title_fit + title_no_fit`
- `title_fit = personal + domain_mismatch + qualified`

## 8. LLM LAYER
- `llm/` module: `chatJson(messages, schema)`, JSON mode + fence-strip/first-JSON fallback, retries with exponential backoff + jitter, `LLM_CONCURRENCY` (default 5), `LLM_RPM`.
- Two prompt types: editable criteria prompt vs fixed runtime output-contract + prompt-injection defense wrapper.
- Meta-prompt generates `{ icp_summary, segments, company_fit_prompt, title_fit_prompt }`.
- Batch sizes: `COMPANY_FIT_BATCH_SIZE` (default 20), `TITLE_FIT_BATCH_SIZE` (default 60). Retry missing/invalid IDs in smaller batches; mark `error` on exhaustion.
- `LLM_PROVIDER=mock` deterministic offline/test mode.

## 9. API ROUTES
Node runtime, `dynamic = 'force-dynamic'`, zod validation, consistent JSON errors, `await params`:
- `GET /api/campaigns`, `POST /api/campaigns`, `GET /api/campaigns/:id`, `DELETE /api/campaigns/:id`
- `POST /api/campaigns/:id/icp`
- `POST /api/campaigns/:id/import`, `POST /api/campaigns/:id/import/complete`
- `POST /api/campaigns/:id/tick` (`maxDuration = 60`), `POST .../pause`, `POST .../resume`, `POST .../rerun`, `POST .../retry-failed`
- `GET/PUT /api/campaigns/:id/prompts`, `POST .../prompts/regenerate`
- `GET /api/campaigns/:id/leads`
- `GET /api/campaigns/:id/export`, `GET .../files/icp`, `GET .../import-errors`

## 10. UI
Match the 6 wireframe screens + Settings + Files tab + prompts-used drawer.

## 11. PERFORMANCE TARGETS
`scripts/generate-large-csv.ts` for 50k rows; fast import+clean (<1m), leads pagination <500ms, streaming export.

## 12. TESTING (vitest)
Unit tests for all business rules + integration test (pipeline with mock LLM, corrupt row, pause/resume, expired lease crash recovery) + real sample CSV run in `docs/SAMPLE_RUN.md`.

## 13. REPO DELIVERABLES & 14. PHASE PLAN & 15. DEFINITION OF DONE
- `README.md`, `.env.example`, `docs/SPEC.md`, `docs/DECISIONS.md`, `docs/DATA_NOTES.md`, `docs/ICP_NOTES.md`, `docs/AUDIT.md`, `docs/SAMPLE_RUN.md`.
- Phases P0 through P11 executed sequentially with typecheck, lint, tests, and small Conventional Commits pushed to `origin main`.
