# Sample Dataset Notes (`roister_market_research_mixed.csv`)

## File & Format Overview
- **File location (local only, gitignored)**: `docs/assignment/roister_market_research_mixed.csv`
- **Size**: 658,194 bytes
- **Encoding & Line Endings**: UTF-8 with BOM (`EF BB BF`), CRLF (`\r\n`) line endings. Some descriptions contain Unicode typographic punctuation (curly quotes, `™`, `®`, `\u200b` zero-width spaces, en/em dashes) and Unicode line/paragraph formatting or non-ASCII names.
- **Row Count**: 337 data rows + 1 header row (every row has 49 columns; 0 blank lines).
- **Columns (49 total)**:
  - Person fields: `First Name`, `Last Name`, `Full Name`, `Title`, `Organization`, `Email`, `Business Status`, `Domain Settings`, `Mobile Phone`, `Location`, `Country`, `State`, `City`, `Seniority`, `Department`, `LinkedIn`, `Last Updated`, `AI Ark People ID`
  - Company fields: `Company Name`, `Company Name for Emails`, `Company Employee Count`, `Company Size`, `Company Total headcount growth (12 months)`, `Company Industry`, `Company Industry Tags`, `Company Product and Services`, `Company Description`, `Company SEO Description`, `Company Website`, `Company LinkedIn`, `Company LinkedIn Followers`, `Company X (Twitter)`, `Company Facebook`, `Company Instagram`, `Company Type`, `Company Number Of Locations`, `Company Location`, `Company Country`, `Company State`, `Company City`, `Company Primary Phone`, `Company Founding Year`, `Company Annual Revenue`, `Company Total Funding`, `Company Last Funding Type`, `Company Last Funding Amount`, `Company Last Funding Date`, `Company AI Ark account ID`, `Company Last Updated`

## Column Mapping Findings & Traps
1. **Duplicate / Overlapping Company Name Columns**: `Organization` and `Company Name` are both present (identical across all 337 rows in the sample), AND `Company Name for Emails` exists as a pre-cleaned variant. Mapper must map `Company Name` (exact match priority over `Organization`) to `company_name` and NOT map `Company Name for Emails`.
2. **Two Employee Count Columns**:
   - `Company Employee Count`: range bucket strings (`51-200` ×154, `11-50` ×72, `201-500` ×61, `501-1000` ×7, `1001-5000` ×6, `2-10` ×1, empty ×36).
   - `Company Size`: numeric headcounts (`24` to `199`, empty ×36). Note that some companies (e.g. TeraSky) have `Company Employee Count: "201-500"` while `Company Size: "139"`, or Sparks Research has `"51-200"` and `"28"`. Both should be preserved; map `Company Employee Count` to `employee_count` and include `Company Size` in the LLM company context ("other info").
3. **Person Location vs Company HQ Location**:
   - 56 rows have a different `Country` (person's country, e.g., Israel, Pakistan, India, Mexico, Colombia) than `Company Country` (HQ country, e.g., `United States`).
   - Company fit must evaluate the **company's** geography (`Company Location`, `Company Country`, `Company State`, `Company City`) first, not mistake a remote employee's location for the company HQ! Mapper should prioritize `Company Location` / `Company Country` for `location`.
4. **Company Website instead of Company Domain**:
   - There is no `Company Domain` column; there is `Company Website` (201 unique values, e.g., `http://www.GSDsol.com`, `https://themarlinalliance.com/about-us`, `https://go.adapttechnology.com/Inventor-Corporate-Solutions`, `https://linktr.ee/filtec`). URL parsing + `tldts` handles protocols, `www.`, mixed case, and paths cleanly.
5. **Rich Company Metadata**: `Company Industry Tags`, `Company Product and Services`, and `Company SEO Description` provide valuable signals when `Company Industry` or `Company Description` alone is sparse or broad (e.g., `it services and it consulting` with `market research` or `consulting` in tags).

## Data Quality & Test Cases Observed in the CSV
- **Blank Emails**: **114 rows** have empty `Email` (111 real rows + 3 synthetic `Taylor Test` rows).
- **Duplicate Emails (among non-blank)**:
  - `duplicate@acme.com` ×3 (including `'  DUPLICATE@ACME.COM  '` with surrounding whitespace and uppercase)
  - `duplicate2@acme.com` ×3 (including `'  DUPLICATE2@ACME.COM  '`)
  - `duplicate3@acme.com` ×3 (including `'  DUPLICATE3@ACME.COM  '`)
  - `jturner@gsdsol.com` ×2 (real duplicate!)
- **Malformed Emails**: 6 synthetic malformed rows (`not-an-email`, `not-an-email-2`, `not-an-email-3`, `a@b`, `b@b`, `c@b`).
- **Personal Emails**: 6 synthetic rows:
  - `jane@gmail.com`, `jane2@gmail.com`, `jane3@gmail.com` with `Acme Inc` / `https://acme.com` (should drop as personal email if reaching post-fit)
  - `jamie@gmail.com`, `jamie2@gmail.com`, `jamie3@gmail.com` with `Gmail` / `https://gmail.com` (exception: company domain == email provider domain -> keep if reaching post-fit)
- **Domain Mismatches & Variations**:
  - Synthetic: `lee@otherco.com`, `lee2@otherco.com`, `lee3@otherco.com` vs `https://acme.com` (mismatch); `pat@acme.io`, `pat2@acme.io`, `pat3@acme.io` vs `https://acme.com` (different TLD -> match).
  - Real rows with distinct email domains vs website domains: e.g., `philpottm@mytnpr.com` vs `http://www.healthnetworkone.com`, `laura@subscribeit.com` vs `http://www.allbluesolutions.com`, `kevin_yap@oneaffiniti.com` vs `https://extu.com`, `howiszak@filtec.com` vs `https://linktr.ee/filtec`, `carey.miller@iii.com` vs `http://innovative.clarivate.com`.
- **Names (Prefixes, Unicode, Accents)**:
  - Synthetic prefixes: `Dr. Jane` (`Dr. Jane Test`, `Dr. Jane Test2`, `Dr. Jane Test3`).
  - Real accented / non-Latin scripts: `Ochoa Guillén`, `Diaz Mondragón`, `לימור שלום` (Hebrew characters — confirms our name cleaner MUST preserve Unicode letters `\p{L}` and combining marks `\p{M}`!).
  - Missing `Last Name`: 1 real row has empty `Last Name`.
- **Company Names (Suffixes, Headlines, Parentheses, Symbols)**:
  - Legal suffixes: `, Inc.`, `Inc.`, `Inc`, `, LLC`, `LLC.`, `Corp.`, `Corp`, `Co.`, `L.P.`, `Ltd.`
  - Headlines/separators: `BTA - Business Technology Architects`, `ITS - Internet Travel Solutions`, `Pride Solutions - Global Consultancy Company`, `Innovative, from Clarivate`
  - Parentheses: `Golden Star Technology Inc (GST)`, `Pharmacy Healthcare Solutions, LLC (PHSL)`, `Quarry (now Marketbridge)`
  - Decorative symbols: `Quantum Outsourcing Group®`
  -Note on `Golden Star Technology Inc (GST)`: Part before parenthesis has `Inc` (legal-style name), while `(GST)` is an acronym. Wait—let's check the exact rule in Section 7.6C (`TFWW, Inc (TForce Worldwide)` → `TForce Worldwide`) and document edge cases cleanly in `docs/DECISIONS.md`.
- **Unique Dedupe Ratios in Sample**:
  - 337 total rows → ~201 unique `(Company Name, Company Website)` pairs and 124 unique normalized job titles (after filtering blank/malformed/duplicate emails, even fewer!).
- **Note on the 36 Synthetic Rows**:
  - All 36 synthetic test rows (`Acme Inc`, `Northwind LLC`, `Gmail`) have `Title = "Engineering Manager"` and empty `Company Industry`, `Company Employee Count`, `Company Size`, and `Company Description`. When scored strictly against the Market Research ICP (`Roister_ICP_v5_market_research_segment.pdf`), those companies lack fit info (`no_fit`), whereas preprocessing test rows (blank, malformed, duplicate) are exercised regardless of ICP, and post-fit synthetic cases are thoroughly covered by both unit tests and integration fixtures.
