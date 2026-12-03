# Requirements & Rules Audit (`docs/AUDIT.md`)

Verification audit of all hard requirements (`R1`–`R14`) and business rules (`7.1`–`7.8`) from `docs/SPEC.md` and the assignment PDF.

## Hard Requirements (`R1`–`R14`)

| ID | Requirement | Implementation Location | Verification |
| --- | --- | --- | --- |
| **R1** | Leads CSV + ICP PDF inputs per campaign | `src/app/campaigns/new/page.tsx`, `src/app/api/campaigns/[id]/icp/route.ts`, `src/app/api/campaigns/[id]/import/route.ts` | Tested in browser E2E with `roister_market_research_mixed.csv` + `Roister_ICP_v5_market_research_segment.pdf` |
| **R2** | Workflow order: create → import + ICP → clean → prompts → company fit → title fit → post-fit checks → save qualified → export | `src/lib/pipeline/engine.ts` (`import` → `clean` → `prompts` → `company_fit` → `title_fit` → `finalize`) | Verified in `tests/pipeline/integration.test.ts` and live browser sample run |
| **R3** | Preprocessing removes blank, malformed, duplicate emails; records CSV parse errors and continues | `src/lib/rules/email.ts`, `src/lib/pipeline/stages/clean.ts`, `src/lib/csv-client.ts`, `src/app/api/campaigns/[id]/import/complete/route.ts` | Unit tested (`tests/rules/email.test.ts`); integration tested with `import_errors` row; sample CSV dropped `114` blank, `6` malformed, `7` duplicate |
| **R4** | Company-fit and title-fit prompts auto-generated from ICP and editable in app | `src/lib/llm/prompts.ts`, `src/lib/pipeline/stages/prompts.ts`, `src/app/api/campaigns/[id]/prompts/*`, `src/components/campaign/PromptsTab.tsx` | Verified live Gemini prompt generation, editing, saving, reset, regenerate, and re-run |
| **R5** | Company fit evaluates description, industry, employee count, location, and other info; only fit advances | `src/lib/pipeline/stages/company-fit.ts`, `src/lib/rules/column-mapping.ts` | Verified with live Gemini (`12` fit / `198` no_fit) and mock integration suite |
| **R6** | Title fit evaluates job titles only on `company_fit` leads; only fit advances | `src/lib/pipeline/stages/title-fit.ts` | Verified with live Gemini (`11` fit / `1` no_fit out of `12` company-fit leads) |
| **R7** | Post-fit checks: (a) personal email, (b) domain mismatch, (c) clean person/company names | `src/lib/rules/domain.ts`, `src/lib/rules/name-cleaning.ts`, `src/lib/pipeline/stages/finalize.ts` | Unit tests (`domain.test.ts`, `name-cleaning.test.ts`), integration tests, live sample run (`1` domain mismatch dropped, `10` qualified & cleaned) |
| **R8** | Final qualified list saved in PostgreSQL, viewable with prompts used, downloadable as CSV | `src/db/schema.ts`, `src/components/campaign/LeadsTab.tsx`, `src/components/campaign/PromptsUsedDrawer.tsx`, `src/app/api/campaigns/[id]/export/route.ts` | Verified in browser, inspected exported UTF-8 BOM CSV (`10` rows, `51` columns) |
| **R9** | Progress reporting during run + full summary breakdown with every required count | `src/lib/campaigns/stats.ts`, `src/components/campaign/ProcessingView.tsx`, `src/components/campaign/OverviewTab.tsx` | Verified all 13 breakdown metrics & live stepper progress on Neon + UI |
| **R10** | Scalable for thousands to tens of thousands of rows without timeouts or OOM | `src/lib/csv-client.ts`, `src/lib/pipeline/import-leads.ts`, `src/lib/pipeline/engine.ts`, `src/app/api/campaigns/[id]/export/route.ts` | Benchmarked 50,000 rows (`47.36s` import, `55.84s` pipeline, `289ms` leads pagination, `3.63 MB` RSS delta on streaming export) |
| **R11** | TypeScript, Next.js/React, Node.js backend, Neon PostgreSQL, LLM chat API | `package.json`, `src/db/index.ts`, `src/lib/llm/client.ts` | Verified via `tsc --noEmit`, `next build`, Neon connectivity script, live Gemini run |
| **R12** | Deployment readiness (`vercel.json`, public URL instructions, smoke checklist) | `vercel.json`, `docs/DEPLOY.md`, `README.md` | `vercel.json` configured with `maxDuration: 60`; production build verified cleanly |
| **R13** | Public GitHub repo with `README.md`, `.env.example`, local-run instructions | `README.md`, `.env.example`, `.gitignore` | Pushed cleanly to `origin/main`; `.env.local` and sample CSV strictly gitignored |
| **R14** | Stop/pause and resume; recover interrupted jobs from last completed batch | `src/lib/pipeline/lease.ts`, `src/app/api/campaigns/[id]/pause/route.ts`, `resume/route.ts` | Tested in `tests/pipeline/integration.test.ts` (pause/resume + expired-lease crash recovery verifying `attempts === 1`) |

## Business Rules (`7.1`–`7.8`)

| Rule | Description | Implementation | Test / Verification |
| --- | --- | --- | --- |
| **7.1** | Normalized header auto-mapping & missing-email block; HQ location & range employee count precedence | `src/lib/rules/column-mapping.ts` | `tests/rules/column-mapping.test.ts` + 11/11 auto-mapped on 49-col sample CSV |
| **7.2** | Blank, malformed (local/domain/TLD rules), and lowest-row duplicate email removal | `src/lib/rules/email.ts`, `src/lib/pipeline/stages/clean.ts` | `tests/rules/email.test.ts` + sample CSV (`114` blank, `6` malformed, `7` duplicate) |
| **7.3 / 8** | Meta-prompt ICP generation, editable criteria + fixed runtime safety/JSON wrapper, batch retries, mock mode | `src/lib/llm/*` | `tests/llm/llm.test.ts` + live `gemini-3.5-flash-lite` sample run |
| **7.4** | Unique `company_key` dedupe, compact non-empty fields, ~700-char description, `matched_segment`, missing info → `no_fit` | `src/lib/rules/keys.ts`, `src/lib/llm/prompts.ts`, `src/lib/pipeline/stages/company-fit.ts` | `tests/rules/invariants.test.ts`, `tests/llm/llm.test.ts`, live sample (`147` unique companies) |
| **7.5** | Unique `title_key` (+ `segment` if multi-segment), blank title → `no_fit`, variants/abbreviations | `src/lib/pipeline/stages/title-fit.ts`, `src/lib/llm/prompts.ts` | `tests/pipeline/integration.test.ts`, live sample (`11` unique titles) |
| **7.6A** | 13 public personal email domains dropped unless company domain equals provider domain | `src/lib/rules/constants.ts`, `src/lib/rules/domain.ts` | `tests/rules/domain.test.ts`, `tests/pipeline/integration.test.ts` (`jamie@gmail.com` @ `gmail.com` kept) |
| **7.6B** | `tldts` registrable domain label comparison (URLs, subdomains, variant TLDs, hyphens, company name fallback) | `src/lib/rules/domain.ts` | All 7 Section 7.6B table cases verified in `tests/rules/domain.test.ts` |
| **7.6C** | Person prefixes (`Dr`, `Prof`, etc., `Dr.John`), emoji/symbol stripping, multi-word rule, legal suffixes, headlines, parentheses | `src/lib/rules/name-cleaning.ts` | All Section 7.6C examples verified in `tests/rules/name-cleaning.test.ts` |
| **7.7** | Streaming UTF-8 BOM CSV with original column order, cleaned names, lowercased emails, `company_fit`, `title_fit` | `src/lib/rules/csv-export.ts`, `src/app/api/campaigns/[id]/export/route.ts` | `tests/rules/csv-export.test.ts` + inspected real downloaded CSV (`51` headers, BOM present) |
| **7.8** | Four funnel invariants enforced & checked in UI Overview | `src/lib/rules/invariants.ts`, `src/components/campaign/OverviewTab.tsx` | `tests/rules/invariants.test.ts`, integration tests, 50k benchmark, live sample run |
