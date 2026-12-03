# Deployment Guide (Vercel + Neon PostgreSQL)

## 1. Prerequisites
- Public GitHub repository: `https://github.com/piyush5093/Lead-List-Qualification`
- Neon PostgreSQL database (pooled + unpooled connection strings)
- OpenAI-compatible LLM API key (e.g. Google Gemini API key)

## 2. Database Migration
Before or during the initial deploy, apply committed Drizzle migrations to Neon using the **unpooled** connection string:

```bash
DATABASE_URL_UNPOOLED="postgresql://..." npm run db:migrate
```

## 3. Deploy to Vercel
1. Sign in to [Vercel](https://vercel.com) and click **Add New → Project**.
2. Import the GitHub repository `piyush5093/Lead-List-Qualification`.
3. Keep framework preset **Next.js** (Build Command: `npm run build`, Output Directory: default `.next`).
4. Configure the following **Environment Variables** in Project Settings (for Production and Preview):
   - `DATABASE_URL`: Neon **pooled** connection string (`...-pooler...sslmode=require`)
   - `DATABASE_URL_UNPOOLED`: Neon **unpooled** direct connection string
   - `LLM_PROVIDER`: `openai-compatible`
   - `LLM_BASE_URL`: `https://generativelanguage.googleapis.com/v1beta/openai/`
   - `LLM_API_KEY`: `<your Gemini / OpenAI-compatible API key>`
   - `LLM_MODEL`: `gemini-3.5-flash-lite`
   - `LLM_CONCURRENCY`: `5`
   - `LLM_RPM`: `60`
   - `COMPANY_FIT_BATCH_SIZE`: `20`
   - `TITLE_FIT_BATCH_SIZE`: `60`
   - `TICK_BUDGET_MS`: `45000`
   - `MAX_ROWS_PER_CAMPAIGN`: `100000`
5. Click **Deploy**.

> Note on Vercel plan limits: `vercel.json` configures `maxDuration: 60` for `/api/campaigns/[id]/tick`, `/api/campaigns/[id]/prompts/regenerate`, and `/api/campaigns/[id]/export`. On Vercel Hobby plans where function max duration is capped lower (e.g., 10s–60s depending on Fluid Compute settings), set `TICK_BUDGET_MS` accordingly (for example `45000` when 60s is enabled, or `8000` if capped at 10s).

## 4. Post-Deploy Smoke Test Checklist
Once your live URL (`https://<your-app>.vercel.app`) is ready, verify:
1. **Dashboard (`/`)**: Loads with no console or 500 errors; lists existing campaigns from Neon.
2. **Settings (`/settings`)**: Displays configured provider, model (`gemini-3.5-flash-lite`), batch sizes, and personal-email domain list with **no API key** exposed.
3. **Create Campaign (`/campaigns/new`)**:
   - Upload `docs/assignment/roister_market_research_mixed.csv` and `docs/assignment/Roister_ICP_v5_market_research_segment.pdf`.
   - Confirm headers and mapping chips detect `Email`, `Company Name`, `Company Website`, `Company Industry`, `Company Employee Count`, `Company Location`, `Company Description`.
   - Submit and verify chunked upload progress reaches 100% and navigates to `/campaigns/<id>`.
4. **Live Processing & Pause/Resume (`/campaigns/<id>`)**:
   - Watch 5-step stepper progress through `Import` → `Clean` → `Company Fit` → `Title Fit` → `Finalize`.
   - Test **Pause** mid-run and **Resume** from checkpoint.
5. **Completed Tabs**:
   - **Overview**: Verify funnel numbers satisfy `imported = blank + malformed + duplicate + remaining`, `remaining = companyFit + companyNoFit`, `companyFit = titleFit + titleNoFit`, `titleFit = personal + domainMismatch + qualified`.
   - **Prompts**: Verify ICP-specific prompts appear; edit a prompt, save, and verify stale banner + **Re-run company & title fit** button.
   - **Files**: Download the stored ICP PDF and verify CSV metadata / parse error count.
   - **Leads**: Test Company Fit, Title Fit, Status dropdown filters, email search, pagination, **View prompts used** drawer, and **Export CSV** download (`UTF-8` with BOM, cleaned names, lowercased emails, appended `company_fit` and `title_fit`).
6. **Delete Campaign**: Use the `...` menu on `/` to delete a test campaign cleanly.
