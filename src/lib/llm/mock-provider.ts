import type { ChatMessage } from "./prompts";

interface MockCompanyItem {
  id: string;
  name?: string;
  domain?: string;
  industry?: string;
  employee_count?: string;
  location?: string;
  description?: string;
  other_info?: Record<string, string>;
}

interface MockTitleItem {
  id: string;
  job_title: string;
  segment?: string;
}

function parseNumericRange(raw: string | undefined): { min: number; max: number } | null {
  if (!raw) return null;
  const cleaned = raw.replace(/,/g, "").trim();
  const rangeMatch = cleaned.match(/(\d+)\s*[-–to]+\s*(\d+)/i);
  if (rangeMatch?.[1] && rangeMatch?.[2]) {
    return {
      min: Number.parseInt(rangeMatch[1], 10),
      max: Number.parseInt(rangeMatch[2], 10),
    };
  }
  const plusMatch = cleaned.match(/(\d+)\s*\+/);
  if (plusMatch?.[1]) {
    const min = Number.parseInt(plusMatch[1], 10);
    return { min, max: Number.MAX_SAFE_INTEGER };
  }
  const singleMatch = cleaned.match(/^(\d+)$/);
  if (singleMatch?.[1]) {
    const val = Number.parseInt(singleMatch[1], 10);
    return { min: val, max: val };
  }
  return null;
}

function extractTargetRangeFromPrompt(promptLower: string): { min: number; max: number } {
  if (promptLower.includes("51-500") || promptLower.includes("51–500")) {
    return { min: 51, max: 500 };
  }
  if (promptLower.includes("51-200") || promptLower.includes("51–200") || promptLower.includes("101-200")) {
    return { min: 51, max: 200 };
  }
  const match = promptLower.match(/\b(\d+)\s*[-–]\s*(\d+)\s*employees/);
  if (match?.[1] && match?.[2]) {
    return {
      min: Number.parseInt(match[1], 10),
      max: Number.parseInt(match[2], 10),
    };
  }
  return { min: 10, max: 500 };
}

function evaluateMockPromptGeneration(icpText: string): string {
  const lower = icpText.toLowerCase();
  const isMarketResearch = lower.includes("market research");
  const isSoftware = lower.includes("software") || lower.includes("saas");

  const segments = isMarketResearch
    ? [
        {
          name: "Market Research & Consulting Firms",
          summary:
            "Market research, analytics, and consulting firms (51-200 employees) in North America and Europe seeking to cut SDR costs and improve outbound lead quality.",
          target_titles: [
            "Chief Marketing Officer",
            "Director of Sales",
            "VP of Strategy",
            "Sales Manager",
          ],
        },
      ]
    : [
        {
          name: isSoftware ? "B2B Software Companies" : "Core ICP Segment",
          summary:
            "Target B2B organizations matching the firmographic, geographic, and industry criteria in the uploaded ICP.",
          target_titles: isSoftware
            ? ["Chief Technology Officer", "Engineering Manager", "DevOps Lead"]
            : ["Chief Marketing Officer", "Director of Sales", "VP of Strategy", "Sales Manager"],
        },
      ];

  const companyFitPrompt = isMarketResearch
    ? [
        "Role: B2B lead qualification analyst evaluating companies against Roister's Ideal Customer Profile.",
        "Target Segment: Market Research & Consulting Firms (Professional Services / Consulting / Market Research & Consulting).",
        "Inclusion Criteria:",
        "- Industry: Market research, business consulting, IT consulting, professional services, analytics, or B2B advisory firms.",
        "- Employee Count: 51-200 employees (read ranges like '51-100', '101-200', or '51-200' as fitting; '1,001-5,000' or '201-500' or '11-50' are outside range unless verified inside 51-200).",
        "- Geography: Headquarters in North America or Europe.",
        "Exclusions: Construction, oil & gas, truck transportation, retail, heavy manufacturing, firms with no tech budget, or firms relying solely on inbound/in-house SDR expansion.",
        "Inputs Provided: name, domain, industry, employee_count, location, description, other_info.",
        "Missing Data & Strictness: Decide using available fields; if company industry, description, and headcount are missing so ICP fit cannot be verified, return no_fit. Be strict on size and out-of-scope industries.",
      ].join("\n")
    : [
        "Role: B2B lead qualification analyst evaluating companies against the provided ICP.",
        `ICP Context: ${icpText.trim().slice(0, 600)}`,
        "Inclusion Criteria: Target companies matching the ICP industries, employee size range (e.g., reading ranges like '51-200' vs '1,001-5,000'), and target geography.",
        "Exclusions: Out-of-scope industries, companies outside target headcount or geography, and disqualifying signals noted in the ICP.",
        "Inputs Provided: name, domain, industry, employee_count, location, description, other_info.",
        "Missing Data & Strictness: Decide using available fields; if insufficient data prevents judging ICP fit, return no_fit.",
      ].join("\n");

  const titleFitPrompt = isMarketResearch
    ? [
        "Evaluate whether a lead's job title matches Roister's target decision-makers for Market Research & Consulting Firms.",
        "Target Titles: Chief Marketing Officer (CMO), Director of Sales, VP of Strategy, Sales Manager.",
        "Accept direct equivalents, abbreviations, and senior leadership variants in Sales, Marketing, or Strategy (e.g., CMO, Chief Marketing Officer (CMO), VP of Sales, Director of Business Development & Sales, Regional Sales Manager, Head of Strategy).",
        "Non-Fits: Engineering, IT infrastructure, HR, finance/accounting, customer support, operations-only roles, interns, assistants, students, and external coaches/consultants.",
        "Unclear or blank titles must be marked no_fit.",
      ].join("\n")
    : [
        "Evaluate whether a lead's job title matches the decision-maker personas in the ICP.",
        `Target Personas: ${segments.flatMap((s) => s.target_titles).join(", ")}.`,
        "Recognize common abbreviations and seniority equivalents (e.g., CTO, VP Eng, Head of DevOps, CMO, Director of Sales).",
        "Non-Fits: Unrelated departments, interns, assistants, students, and external consultants unless specified.",
        "Blank or unclear job titles must be marked no_fit.",
      ].join("\n");

  return JSON.stringify({
    icp_summary: isMarketResearch
      ? "Roister targets B2B Market Research & Consulting Firms (51-200 employees) in North America and Europe, selling to CMOs, Directors of Sales, VPs of Strategy, and Sales Managers."
      : `ICP qualification criteria derived from document (${segments[0]?.name ?? "Target Segment"}).`,
    segments,
    company_fit_prompt: companyFitPrompt,
    title_fit_prompt: titleFitPrompt,
  });
}

function evaluateMockCompanyFit(criteriaPrompt: string, companies: MockCompanyItem[]): string {
  const promptLower = criteriaPrompt.toLowerCase();
  const targetRange = extractTargetRangeFromPrompt(promptLower);
  const forceAllFit = promptLower.includes("force_all_fit");
  const isMarketResearchIcp =
    promptLower.includes("market research") || promptLower.includes("consulting");
  const isSoftwareIcp = promptLower.includes("software") || promptLower.includes("saas");

  const results = companies.map((company) => {
    if (forceAllFit) {
      return {
        id: company.id,
        fit: "fit" as const,
        reason: "Matches configured mock prompt override",
        matched_segment: isMarketResearchIcp ? "Market Research & Consulting Firms" : null,
      };
    }

    const hasCoreInfo = Boolean(
      company.industry?.trim() || company.description?.trim() || company.employee_count?.trim(),
    );
    if (!hasCoreInfo) {
      return {
        id: company.id,
        fit: "no_fit" as const,
        reason: "Insufficient company info to verify ICP criteria",
        matched_segment: null,
      };
    }

    const industryText = [
      company.industry ?? "",
      company.description ?? "",
      company.other_info?.["Company Industry Tags"] ?? "",
      company.other_info?.["Company Product and Services"] ?? "",
    ]
      .join(" ")
      .toLowerCase();

    const disqualifiedIndustries = [
      "construction",
      "oil and gas",
      "truck transportation",
      "plastics manufacturing",
      "machinery manufacturing",
      "fitness",
      "moving & storage",
      "government administration",
    ];

    if (disqualifiedIndustries.some((bad) => (company.industry ?? "").toLowerCase().includes(bad))) {
      return {
        id: company.id,
        fit: "no_fit" as const,
        reason: `Industry '${company.industry}' is outside target ICP`,
        matched_segment: null,
      };
    }

    const sizeParsed =
      parseNumericRange(company.employee_count) ??
      parseNumericRange(company.other_info?.["Company Size"]);
    if (sizeParsed) {
      const overlaps =
        sizeParsed.max >= targetRange.min && sizeParsed.min <= targetRange.max;
      if (!overlaps) {
        return {
          id: company.id,
          fit: "no_fit" as const,
          reason: `Headcount '${company.employee_count}' outside ${targetRange.min}-${targetRange.max}`,
          matched_segment: null,
        };
      }
    }

    const locLower = (company.location ?? "").toLowerCase();
    const validLocations = [
      "united states",
      "usa",
      "canada",
      "north america",
      "europe",
      "uk",
      "united kingdom",
      "germany",
      "france",
      "netherlands",
    ];
    if (
      locLower &&
      (promptLower.includes("north america") || promptLower.includes("europe")) &&
      !validLocations.some((loc) => locLower.includes(loc))
    ) {
      return {
        id: company.id,
        fit: "no_fit" as const,
        reason: `Location '${company.location}' outside North America/Europe`,
        matched_segment: null,
      };
    }

    let industryMatch = false;
    if (isMarketResearchIcp) {
      industryMatch =
        industryText.includes("market research") ||
        industryText.includes("consulting") ||
        industryText.includes("professional services") ||
        industryText.includes("advisory") ||
        industryText.includes("analytics");
    } else if (isSoftwareIcp) {
      industryMatch =
        industryText.includes("software") ||
        industryText.includes("saas") ||
        industryText.includes("cloud") ||
        industryText.includes("technology");
    } else {
      industryMatch = Boolean(company.industry?.trim() || company.description?.trim());
    }

    if (!industryMatch) {
      return {
        id: company.id,
        fit: "no_fit" as const,
        reason: `Industry '${company.industry ?? "unknown"}' does not match target segment`,
        matched_segment: null,
      };
    }

    return {
      id: company.id,
      fit: "fit" as const,
      reason: "Matches target industry, headcount range, and geography",
      matched_segment: isMarketResearchIcp
        ? "Market Research & Consulting Firms"
        : isSoftwareIcp
          ? "B2B Software Companies"
          : null,
    };
  });

  return JSON.stringify({ results });
}

function evaluateMockTitleFit(criteriaPrompt: string, titles: MockTitleItem[]): string {
  const promptLower = criteriaPrompt.toLowerCase();
  const forceAllFit = promptLower.includes("force_all_fit");
  const targetsTech =
    promptLower.includes("cto") ||
    promptLower.includes("engineering manager") ||
    promptLower.includes("devops");
  const targetsSalesMarketing =
    promptLower.includes("chief marketing officer") ||
    promptLower.includes("director of sales") ||
    promptLower.includes("sales manager") ||
    promptLower.includes("vp of strategy");

  const nonFitKeywords = [
    "intern",
    "assistant",
    "student",
    "receptionist",
    "accountant",
    "bookkeeper",
    "coordinator",
    "recruiter",
  ];

  const results = titles.map((item) => {
    const title = item.job_title.trim();
    if (!title) {
      return { id: item.id, fit: "no_fit" as const, reason: "Blank job title" };
    }

    if (forceAllFit) {
      return { id: item.id, fit: "fit" as const, reason: "Matches configured mock prompt override" };
    }

    const lower = title.toLowerCase();
    if (nonFitKeywords.some((bad) => lower.includes(bad)) && !lower.includes("director")) {
      return {
        id: item.id,
        fit: "no_fit" as const,
        reason: "Non-decision-maker / excluded role",
      };
    }

    let isMatch = false;
    if (targetsTech) {
      isMatch =
        lower.includes("cto") ||
        lower.includes("chief technology officer") ||
        lower.includes("engineering manager") ||
        lower.includes("vp eng") ||
        lower.includes("vp of engineering") ||
        lower.includes("devops") ||
        lower.includes("head of engineering");
    }

    if (!isMatch && (targetsSalesMarketing || !targetsTech)) {
      isMatch =
        lower.includes("chief marketing officer") ||
        /\bcmo\b/.test(lower) ||
        lower.includes("director of sales") ||
        lower.includes("sales director") ||
        lower.includes("sales manager") ||
        lower.includes("vp of strategy") ||
        lower.includes("vice president of strategy") ||
        lower.includes("vp strategy") ||
        lower.includes("vp of sales") ||
        lower.includes("vice president of sales") ||
        (lower.includes("director") && lower.includes("sales"));
    }

    return isMatch
      ? {
          id: item.id,
          fit: "fit" as const,
          reason: "Matches target decision-maker title and seniority",
        }
      : {
          id: item.id,
          fit: "no_fit" as const,
          reason: "Role does not match target ICP decision-makers",
        };
  });

  return JSON.stringify({ results });
}

export function runMockLlmCompletion(messages: ChatMessage[]): string {
  const systemText = messages.find((m) => m.role === "system")?.content ?? "";
  const userText = messages.find((m) => m.role === "user")?.content ?? "";

  try {
    const parsedUser = JSON.parse(userText) as {
      task?: string;
      companies?: MockCompanyItem[];
      titles?: MockTitleItem[];
    };
    if (parsedUser.task === "company_fit" && Array.isArray(parsedUser.companies)) {
      return evaluateMockCompanyFit(systemText, parsedUser.companies);
    }
    if (parsedUser.task === "title_fit" && Array.isArray(parsedUser.titles)) {
      return evaluateMockTitleFit(systemText, parsedUser.titles);
    }
  } catch {
    // Not JSON payload — prompt generation request
  }

  return evaluateMockPromptGeneration(userText);
}
