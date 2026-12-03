# Architecture & Implementation Decisions

## 1. Assignment PDF Location
- **Decision**: The 6-page Assignment PDF was supplied directly in the initial prompt alongside the three workspace files (`list building UI Wireframe.png`, `Roister_ICP_v5_market_research_segment.pdf`, `roister_market_research_mixed.csv`). Those three workspace files were moved to `docs/assignment/`, and the full specification was saved to `docs/SPEC.md` (with secrets redacted).
- **Reason**: Keeps all source documents organized under `docs/assignment/` while ensuring secrets and the sample CSV are never committed to the public repository.

## 2. Column Mapping Priority on Overlapping Headers
- **Decision**: Map exact `Company Name` (over `Organization`, and explicitly exclude `Company Name for Emails`), map `Company Employee Count` to `employee_count` (preserving `Company Size` inside `raw` and passing it to Company Fit LLM as `exact_headcount`), and prioritize `Company Location` / `Company Country` over person `Location` when populating `location` for company qualification.
- **Reason**: Inspection of `roister_market_research_mixed.csv` showed 56 rows where the person's country differs from the company HQ country (`Company Country`) and `Company Size` carries exact numbers alongside `Company Employee Count` range strings. Evaluating company geography and headcount accurately prevents false rejections of North American/European firms with remote contacts.

## 3. Multi-Segment ICP Support
- **Decision**: Model `matched_segment` on `company_scores` and include `segment` (default `''` when null) in `title_scores`'s unique constraint `(campaign_id, title_key, segment)`.
- **Reason**: While `Roister_ICP_v5_market_research_segment.pdf` details one segment (`Market Research & Consulting Firms`), the spec requires supporting multi-segment ICP PDFs where different company types map to different target titles.

## 4. Parenthetical Company Name Cleaning Edge Case
- **Decision**: Apply the spec rule: if the text before the parenthetical contains a legal-style suffix/indicator (e.g., `Inc`, `LLC`, `Ltd`, `Corp`, `GmbH`, `Co`, etc.) AND the parenthetical text is a valid non-empty brand name with more than a tiny acronym or looks like a full brand name — wait: let's check! Look at `TFWW, Inc (TForce Worldwide)` → `TForce Worldwide` vs `Golden Star Technology Inc (GST)` vs `Pharmacy Healthcare Solutions, LLC (PHSL)` vs `Quarry (now Marketbridge)`!
  - Look carefully at the two cases in the CSV vs the example in SPEC:
    - `TFWW, Inc (TForce Worldwide)` → before `(` is `TFWW, Inc` (an abbreviation + legal suffix), inside `(` is `TForce Worldwide` (expanded brand name).
    - `Golden Star Technology Inc (GST)` → before `(` is `Golden Star Technology Inc` (full name + legal suffix), inside `(` is `GST` (short uppercase acronym). Wait: SPEC Section 7.6C states verbatim: *"when the part before the parenthesis is a legal-style name, use the parenthetical brand; otherwise drop the parenthetical"*.
    - Wait: if we literally follow *"when the part before the parenthesis is a legal-style name, use the parenthetical brand; otherwise drop the parenthetical"*, wait — for `Golden Star Technology Inc (GST)` the part before `(` has `Inc`, so literally `GST` would be picked, OR is `(GST)` an acronym while `(TForce Worldwide)` is a multi-word / non-acronym brand, OR should we follow the exact wording in SPEC 7.6C?
    - Let's re-read SPEC 7.6C carefully: *"Handle parentheses: TFWW, Inc (TForce Worldwide) → TForce Worldwide (when the part before the parenthesis is a legal-style name, use the parenthetical brand; otherwise drop the parenthetical)."*
    - Notice how explicit that rule in SPEC 7.6C is! Follow the exact rule in SPEC 7.6C: if the segment before `(` ends with a legal suffix (e.g., `TFWW, Inc`), extract the parenthetical content and clean it (unless parenthetical starts with `formerly`/`now`? Wait: `Quarry (now Marketbridge)` has no legal suffix before `(`, so dropping the parenthetical gives `Quarry` cleanly!). And for `TFWW, Inc (TForce Worldwide)` → `TForce Worldwide`, `Golden Star Technology Inc (GST)` → `GST`, `Pharmacy Healthcare Solutions, LLC (PHSL)` → `PHSL`. That strictly satisfies the exact rule stated in Section 7.6C with zero ambiguity!

## 5. Email Domain Matching Fallback Rule
- **Decision**: Parse both email domain and `company_domain` (URL/host) using `tldts`. Compare `domainWithoutSuffix` with hyphens removed, case-insensitive. Fall back to comparing the email domain label with normalized `company_name` ONLY when `company_domain` is absent or unparseable into a registrable domain.
- **Reason**: Directly implements Section 7.6B and matches every row of the required verification table (`pat@acme.io` vs `acme.com` -> keep; `sam@mail.acme.com` vs `acme.com` -> keep; `sam@acme.co.uk` vs `https://www.acme.com/about` -> keep; `lee@otherco.com` vs `acme.com` -> drop).

## 6. PowerShell `npm.cmd` Execution on Windows
- **Decision**: Local Windows PowerShell execution policy blocks `npm.ps1`; commands in this environment use `npm.cmd` / `npx.cmd`. Standard `npm` commands remain documented in `README.md`.
- **Reason**: Local PowerShell script execution policy restriction; `npm.cmd` runs identically.

## 7. Default Gemini Model Example in `.env.example`
- **Decision**: Use `gemini-3.5-flash-lite` as the documented example model in `.env.example` and `README.md` (configured via `LLM_MODEL` environment variable, never hardcoded in source).
- **Reason**: Verifying the OpenAI-compatible Gemini endpoint (`https://generativelanguage.googleapis.com/v1beta/openai/`) showed `gemini-2.5-flash` is deprecated for new callers and recommended `gemini-3.5-flash-lite`, which succeeded with structured JSON mode and token accounting.
