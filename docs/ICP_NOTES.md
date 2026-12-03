# ICP Notes (`Roister_ICP_v5_market_research_segment.pdf`)

## Overview
- **Source file**: `docs/assignment/Roister_ICP_v5_market_research_segment.pdf` (2 pages)
- **Organization / Seller**: Roister (`roister Core™`, `roister.ai`) — AI-driven Sales Development platform for B2B companies, automating outbound tasks and offering services for strategy and quality.
- **Lead Magnet**: Free AI sales strategy audit to identify inefficiencies and improve cost savings and lead quality.

## Segments Defined in the ICP
The ICP Summary lists 7 best-fit segment names at a high level:
`Market Research & Consulting Firms`, `SaaS Companies`, `Cloud Infrastructure & DevOps`, `E-commerce & Shipping`, `Franchise-Focused Accounting`, `Manufacturing And Wholesale`, `Marketing Agencies`.

However, **this PDF provides the detailed segment profile for ONE segment**:
### Segment: `Market Research & Consulting Firms`
- **Description**: Firms offering market insights and consulting services.
- **Industry / Niche / Sub-Niche**:
  - Industry: `Professional Services`
  - Niche: `Consulting`
  - Sub-Niche: `Market Research & Consulting`
- **Pains**:
  - High SDR costs reducing profitability.
  - Inefficient workflows from manual lead qualification.
  - Low-quality leads affecting advisory efficiency.
- **Solutions & Value Prop**:
  - Automates lead gen, 24/7 AI management, reducing reliance on costly SDRs; cuts SDR costs and improves lead quality and efficiency.
- **Firmographics**:
  - **Headcount / Employee Size**: `51-100, 101-200` (effectively **51–200 employees**).
  - **Target Location**: `North America, Europe` (e.g., United States, Canada, European countries).
- **Decision Makers (Target Job Titles / Personas)**:
  - **Primary Buyer Titles**: `Chief Marketing Officer`, `Director of Sales`
  - **Secondary Buyer Titles**: `VP of Strategy`, `Sales Manager`
- **Positive Fit Signals**:
  - Goal to cut costs.
  - Expanding sales efforts.
- **Negative Fit Signals**:
  - Growing in-house SDRs.
  - Moved to a new platform.
- **Disqualifying Signals / Exclusions**:
  - No budget for tech investments.
  - Relies solely on inbound marketing.
  - Out-of-scope industries (e.g., construction, heavy manufacturing/oil & gas unless consulting/market research) or headcount outside 51–200 or locations outside North America & Europe.

## Architectural Implications for Prompt Generation & Scoring
1. Even though this PDF details one primary segment (`Market Research & Consulting Firms`), future ICP PDFs used during grading may define **multiple detailed segments** with distinct company criteria and distinct target titles per segment.
2. Therefore:
   - The meta-prompt will always extract `segments: Array<{ name, summary, target_titles }>` from the ICP text.
   - `company_scores` includes `matched_segment` (nullable string).
   - `title_scores` includes `segment` (normalized string, empty string `""` when single-segment / no segment) in its unique key `(campaign_id, title_key, segment)` so multi-segment ICPs evaluate each `(title, segment)` combination accurately while keeping single-segment deduplication optimal.
3. Because the sample CSV contains `Company Employee Count` (e.g., `"51-200"`, `"201-500"`, `"11-50"`) AND `Company Size` (exact integer e.g., `"139"`, `"28"`), and `Company Country` / `Company Location` alongside person `Location`, the company-fit prompt and company payload must supply **company-level** location and both headcount fields clearly labeled so the LLM evaluates company headcount and company HQ geography accurately.
