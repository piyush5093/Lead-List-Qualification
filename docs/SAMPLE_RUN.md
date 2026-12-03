# Sample Run Report — Real CSV & Live Gemini LLM

## Run Metadata
- **Date**: 2026-12-03
- **Campaign Name**: `Roister Market Research – Live Sample`
- **Campaign ID**: `1301d454-047f-4234-bec4-a38b60b0ab93`
- **Execution Mode**: Full end-to-end run through the Next.js production UI (`http://localhost:3000`) connected to Neon PostgreSQL and Google Gemini OpenAI-compatible API (`gemini-3.5-flash-lite`, temperature `0`)
- **Input CSV**: `roister_market_research_mixed.csv` (`658,194` bytes, `337` data rows, `49` columns, UTF-8 with BOM)
- **Input ICP PDF**: `Roister_ICP_v5_market_research_segment.pdf` (`51,631` bytes, `2` pages, `1,635` chars extracted)

## Observed Funnel Counts
| Metric | Count |
| --- | ---: |
| Total imported leads | 337 |
| CSV import parse errors | 0 |
| Blank emails (dropped) | 114 |
| Malformed emails (dropped) | 6 |
| Duplicate emails (dropped) | 7 |
| Remaining after preprocessing | 210 |
| Unique companies scored | 147 |
| Company fit | 12 |
| Company no fit | 198 |
| Unique titles scored | 11 |
| Title fit | 11 |
| Title no fit | 1 |
| Dropped – personal email | 0 |
| Dropped – domain mismatch | 1 |
| Final qualified leads | 10 |

## Funnel Invariant Verification (Section 7.8)
- `imported = blank + malformed + duplicate + remaining` → `337 = 114 + 6 + 7 + 210` (`337 == 337`) ✅
- `remaining = company_fit + company_no_fit` → `210 = 12 + 198` (`210 == 210`) ✅
- `company_fit = title_fit + title_no_fit` → `12 = 11 + 1` (`12 == 12`) ✅
- `title_fit = personal + domain_mismatch + qualified` → `11 = 0 + 1 + 10` (`11 == 11`) ✅

## Notable Decisions Observed
- **Deduplication**: `147` unique companies scored once (for `210` cleaned leads) and `11` unique titles scored once (for `12` company-fit leads).
- **Title Rejection**: `pdebartolo@marketlauncher.com` (`Director of Sales Operations` at `MarketLauncher, Inc.`) rejected at title fit (`Sales operations is an excluded support function.`).
- **Domain Mismatch**: `jdugan@tpm.com` at `Hunley` (`http://www.thehunleygroup.com`) dropped at post-fit check B (`Email domain (tpm.com) does not match company domain (thehunleygroup.com)`).
- **Synthetic Test Rows**: The `36` synthetic rows (`Acme Inc`, `Northwind LLC`, `Gmail` with empty industry, employee count, and description) were marked `no_fit` during company fit per Section 7.4 ("If impossible to judge from missing info, return `no_fit`"), while all synthetic blank (`3`), malformed (`6`), and duplicate (`6` extra) email rows were dropped in preprocessing.
- **CSV Export**: `roister-market-research-live-sample-qualified-leads.csv` (`24,853` bytes, UTF-8 BOM verified, `51` columns = `49` original columns in original order with cleaned first/last/company names + lowercased emails + `company_fit` and `title_fit`, `10` rows).

## 50,000-Row Synthetic Scale Benchmark (`LLM_PROVIDER=mock` + Live Neon)
Measured using `npm run gen:large-csv` + `npx tsx scripts/benchmark-50k.ts` (`318` unique companies, `64` unique titles):
- **CSV Generation (50,000 rows)**: `1.03s`
- **Chunked Bulk Import (50,000 rows via `jsonb_to_recordset`)**: `47.36s` (over WAN to Neon `us-east-2`)
- **Full Pipeline (`clean` → `prompts` → `company_fit` → `title_fit` → `finalize`)**: `55.84s` across `2` resumable 45s ticks
- **Leads Table Page 1 Query Latency**: `289 ms`
- **Streaming Keyset Export (`16,107` qualified rows)**: `15.75s` (`3.63 MB` RSS delta)
- **Funnel Invariants**: `invariantsValid: true` (`50,000 = 2,000 + 2,000 + 1,681 + 44,319`; `44,319 = 29,546 + 14,773`; `29,546 = 17,439 + 12,107`; `17,439 = 666 + 666 + 16,107`).
