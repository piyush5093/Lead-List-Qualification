# roister — Lead List Qualification & Data Cleaning Pipeline

Outbound sales lead qualification and data-cleaning application built for **roister**. Upload a leads CSV and an Ideal Customer Profile (ICP) PDF per campaign; the pipeline cleans and deduplicates emails, generates editable company-fit and title-fit prompts from the ICP, evaluates companies and target decision-maker job titles via an LLM, runs post-fit domain and name-cleaning checks, stores the qualified leads in PostgreSQL, and streams the final CSV export.

---

## Architecture Overview

```text
Browser (Next.js App Router + PapaParse Web Worker)
  │
  ├──► POST /api/campaigns/:id/icp        (Multipart PDF <= 4 MB -> unpdf text extraction)
  ├──► POST /api/campaigns/:id/import     (1,000-row idempotent chunks, 3x parallel -> jsonb_to_recordset)
  └──► POST /api/campaigns/:id/tick       (Resumable time-budgeted loop, 45s budget, 90s DB lease)
          │
          ▼
     Shared Engine: runTick(campaignId, budgetMs)  ◄── Also runnable via `npm run worker -- <id>`
       1. clean       — Keyset batches (5,000 rows) + unnest update + SQL window email dedupe
       2. prompts     — Meta-prompt generates company_fit_prompt & title_fit_prompt from ICP
       3. company_fit — Deduplicated unique company_scores + batched concurrent LLM + SQL join update
       4. title_fit   — Deduplicated unique (title, segment) title_scores + batched LLM + SQL join update
       5. finalize    — Personal email filter -> tldts domain match -> name/company cleaning -> stats
          │
          ▼
     GET /api/campaigns/:id/export (Keyset-paginated ReadableStream CSV with UTF-8 BOM)
```

### How It Handles Large Datasets (30k–100k+ Leads)
1. **Browser-Side Streaming & Parallel Chunked Uploads**: Files never pass through a single serverless request body (avoiding Vercel's 4.5 MB limit). PapaParse parses the CSV in a Web Worker and streams 1,000-row idempotent chunks (3 concurrent uploads) keyed on `UNIQUE (campaign_id, row_number)`.
2. **Low-Parameter Bulk SQL Inserts (`jsonb_to_recordset`)**: Server chunk inserts serialize rows into a single JSONB payload unpacked with `jsonb_to_recordset($2::jsonb)`, using only **2 bind parameters** per 1,000 rows (avoiding PostgreSQL's 65,535 bind-parameter ceiling).
3. **Deduplicated LLM Scoring**: Instead of calling the LLM per lead, `company_scores` scores each unique normalized company (`company_key`) once, and `title_scores` scores each unique normalized job title (`title_key` + `segment` when multi-segment) once—reducing 50,000 leads down to hundreds of unique LLM evaluations.
4. **Batched, Concurrent, Self-Healing LLM Layer**: Items are batched (`20` companies/call, `60` titles/call), dispatched with `p-limit` concurrency and sliding-window RPM pacing, retried with exponential backoff + jitter on `429`/`5xx`/malformed JSON, and sub-batched automatically if the LLM drops any item IDs. Unresolved items are marked `error` (never silently coerced to `no_fit`).
5. **Set-Based SQL Updates & Window Deduplication**: Duplicate emails are eliminated in one PostgreSQL window query (`ROW_NUMBER() OVER (PARTITION BY email_norm ORDER BY row_number ASC)`), batch updates use `UPDATE ... FROM unnest(...)`, and fit verdicts propagate across all leads in one `UPDATE ... FROM` join.
6. **Time-Budgeted Resumable Ticks & Lease Recovery**: All state and cursors (`clean_cursor_row`, `finalize_cursor_id`, `company_scores.status`, `title_scores.status`) live in PostgreSQL. `POST /api/campaigns/:id/tick` runs batches within `TICK_BUDGET_MS` (default `45000`) under a 90s atomic DB lease (`lease_owner`, `lease_expires_at`). Crashes, closed tabs, or timeouts recover automatically once the lease expires without re-scoring completed items.
7. **Streaming Keyset CSV Export & Indexing**: Exports stream via `ReadableStream` using keyset pagination (`WHERE campaign_id = $1 AND status = 'qualified' AND id > $lastId ORDER BY id LIMIT 2500`) backed by composite B-tree indexes `(campaign_id, status, id)`, keeping memory flat regardless of list size.

---

## Tech Stack
- **Framework**: Next.js 16 (App Router, Node.js runtime API routes), React 19, TypeScript (strict)
- **Styling**: Tailwind CSS v4, Lucide icons
- **Database**: PostgreSQL on Neon, Drizzle ORM + `drizzle-kit` migrations, `pg` pooled client
- **LLM Layer**: Provider-agnostic `openai` SDK (configured via env for any OpenAI-compatible chat completions endpoint; deterministic `mock` mode for offline testing/benchmarks)
- **Parsing & Domain Rules**: `papaparse` (browser CSV streaming), `unpdf` (serverless PDF text extraction), `tldts` (registrable domain & public-suffix matching), `zod`, `p-limit`
- **Testing**: Vitest (unit + live PostgreSQL integration tests)

---

## Pipeline Stages & Business Rules
1. **Import**: Auto-maps 11 canonical fields (`email`, `first_name`, `last_name`, `full_name`, `job_title`, `company_name`, `company_domain`, `industry`, `employee_count`, `location`, `description`) with priority for company HQ location and company employee count over contact-level location; preserves unmapped fields in `raw`. Skips blank CSV lines silently; records unparseable rows in `import_errors` and continues.
2. **Preprocessing (`clean`)**: Drops blank emails and malformed emails (RFC/structural validation), normalizes emails/keys, and deduplicates valid emails keeping the lowest `row_number`.
3. **Prompt Generation (`prompts`)**: Generates ICP summary, detected segments, `company_fit_prompt`, and `title_fit_prompt` using a meta-prompt. User-editable criteria prompts are wrapped at runtime with an untrusted-input prompt-injection guard and fixed JSON output schema.
4. **Company Fit (`company_fit`)**: Evaluates unique companies using name, domain, industry, headcount, company location, description (truncated to ~700 chars), and relevant metadata. Missing/insufficient info yields `no_fit`.
5. **Title Fit (`title_fit`)**: Evaluates unique job titles (and segment if multi-segment ICP) only for leads that passed `company_fit`. Blank titles yield `no_fit`.
6. **Post-Fit Data Checks (`finalize`)** in strict order:
   - **A. Personal Email**: Drops public mailbox domains (`gmail.com`, `yahoo.com`, `outlook.com`, etc.) unless the company's own domain matches the email provider.
   - **B. Domain Matching**: Uses `tldts` to compare registrable domain labels (ignoring case, `www.`, URL paths/protocols, hyphens, subdomains, and variant TLDs). Falls back to normalized company name only when no company domain is present.
   - **C. Name & Company Cleaning**: Strips whole-token person prefixes (`Dr`, `Prof`, `Professor`, `Mr`, `Mrs`, `Ms`, `Miss`, `Sir`, including `Dr.John` and repeated prefixes) and emojis/symbols (keeping Unicode letters/accents), keeping first word only if a prefix or symbol was removed. Repeatedly strips trailing international legal suffixes (`Inc`, `LLC`, `Ltd`, `Pte Ltd`, `Co., Ltd.`, `GmbH`, `S.A.`, etc.), headlines after spaced `-`/`–`/`—`/`|`/`•`, and resolves legal-prefix parenthetical brands (`TFWW, Inc (TForce Worldwide)` → `TForce Worldwide`).
7. **Export**: Streams UTF-8 CSV with BOM, preserving original column order with cleaned names/company and lowercased emails, plus `company_fit` and `title_fit` columns.

---

## Project Structure
```text
src/
  app/
    page.tsx                          # Screen 1: Campaigns Dashboard
    campaigns/new/page.tsx            # Screen 2: Create Campaign & Chunked Upload
    campaigns/[id]/page.tsx           # Screens 3-6: Processing, Overview, Prompts, Files, Leads
    settings/page.tsx                 # Read-only Runtime Settings
    api/campaigns/...                 # All REST & streaming endpoints (Node runtime)
    api/settings/route.ts             # Public settings endpoint
  components/
    AppShell.tsx, StatusPill.tsx, ToastProvider.tsx, ConfirmDialog.tsx
    campaign/                         # ProcessingView, OverviewTab, PromptsTab, FilesTab, LeadsTab, PromptsUsedDrawer
  db/
    schema.ts                         # Drizzle schema & composite indexes
    index.ts                          # Pooled pg client
  lib/
    rules/                            # Pure unit-tested business logic (mapping, email, domain, cleaning, CSV, invariants)
    llm/                              # OpenAI-compatible client, mock provider, rate limiter, JSON parser, prompts
    pipeline/                         # Resumable tick engine, lease manager, stage runners, bulk JSONB insert
    campaigns/stats.ts                # Funnel stats & invariant verification
    csv-client.ts                     # Browser PapaParse worker streaming + 3-way parallel uploader
    pdf.ts                            # unpdf text extraction
scripts/
  check-db.ts                         # Neon Postgres connectivity check
  check-llm.ts                        # Live LLM endpoint smoke test
  worker.ts                           # Local CLI tick runner (`npm run worker -- <campaignId>`)
  generate-large-csv.ts               # Synthetic 50k CSV generator
  benchmark-50k.ts                    # End-to-end 50k scale & memory benchmark
tests/                                # Vitest unit, PDF, LLM, and Postgres integration test suites
drizzle/                              # Committed SQL migrations
docs/                                 # SPEC.md, DECISIONS.md, DATA_NOTES.md, ICP_NOTES.md, SAMPLE_RUN.md, AUDIT.md, DEPLOY.md
```

---

## Local Setup

1. **Clone & install dependencies**:
   ```bash
   git clone https://github.com/piyush5093/Lead-List-Qualification.git
   cd Lead-List-Qualification
   npm install
   ```

2. **Configure environment variables**:
   ```bash
   cp .env.example .env.local
   ```
   Fill in `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, and your `LLM_API_KEY` (or set `LLM_PROVIDER="mock"` for offline testing).

3. **Apply Drizzle migrations**:
   ```bash
   npm run db:migrate
   ```

4. **Start the development server**:
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000`.

5. **Optional — run the local CLI worker directly** (useful for large datasets without HTTP timeouts):
   ```bash
   npm run worker -- <campaign-uuid>
   ```

---

## Environment Variables

| Variable | Description | Example / Default |
| --- | --- | --- |
| `DATABASE_URL` | Neon pooled PostgreSQL connection string | `postgresql://...-pooler.../neondb?sslmode=require` |
| `DATABASE_URL_UNPOOLED` | Neon direct unpooled string for migrations | `postgresql://.../neondb?sslmode=require` |
| `LLM_PROVIDER` | LLM backend (`openai-compatible` or `mock`) | `openai-compatible` |
| `LLM_BASE_URL` | OpenAI-compatible Chat Completions base URL | `https://generativelanguage.googleapis.com/v1beta/openai/` |
| `LLM_API_KEY` | Provider API key (server-side only) | `your-llm-api-key` |
| `LLM_MODEL` | Chat model identifier | `gemini-3.5-flash-lite` |
| `LLM_CONCURRENCY` | Max parallel LLM calls | `5` |
| `LLM_RPM` | Requests-per-minute limit (`0` = unlimited) | `60` |
| `COMPANY_FIT_BATCH_SIZE` | Unique companies per LLM call | `20` |
| `TITLE_FIT_BATCH_SIZE` | Unique titles per LLM call | `60` |
| `TICK_BUDGET_MS` | Execution time budget per `/tick` HTTP call | `45000` |
| `MAX_ROWS_PER_CAMPAIGN` | Maximum allowed rows per campaign CSV | `100000` |

---

## Scripts & Tests

```bash
npm run typecheck       # TypeScript strict check
npm run lint            # ESLint check
npm test                # Vitest unit + PDF + LLM + Neon integration tests
npm run build           # Production Next.js build
npm run gen:large-csv   # Generate synthetic 50,000-row CSV
```

## Deployment (Vercel + Neon)
See [docs/DEPLOY.md](docs/DEPLOY.md) for exact Vercel environment setup, `vercel.json` function timeout settings (`maxDuration: 60`), and the live URL smoke-test checklist.

## Known Limitations & Assumptions
- **Text-based PDFs**: ICP PDF extraction requires embedded selectable text (scanned image-only PDFs without OCR text are rejected with a clear error).
- **Browser Tab During HTTP Ticking**: On serverless deployments without a background queue daemon, the UI drives `POST /api/campaigns/:id/tick` while the campaign page is open. If the tab closes or crashes mid-run, the 90s DB lease expires and reopening the campaign page (or clicking Resume) automatically resumes from the last completed batch.
- **Public-Suffix Domain Matching**: Corporate aliases that use completely unrelated email domains (e.g. `tpm.com` for `thehunleygroup.com`) are flagged as `dropped_domain_mismatch` unless domain/name labels match per Section 7.6B.
