import { createWriteStream } from "node:fs";
import path from "node:path";
import { UTF8_BOM, formatCsvRow } from "../src/lib/rules/csv-export";

const HEADERS = [
  "First Name",
  "Last Name",
  "Full Name",
  "Title",
  "Organization",
  "Email",
  "Business Status",
  "Domain Settings",
  "Mobile Phone",
  "Location",
  "Country",
  "State",
  "City",
  "Seniority",
  "Department",
  "LinkedIn",
  "Last Updated",
  "AI Ark People ID",
  "Company Name",
  "Company Name for Emails",
  "Company Employee Count",
  "Company Size",
  "Company Total headcount growth (12 months)",
  "Company Industry",
  "Company Industry Tags",
  "Company Product and Services",
  "Company Description",
  "Company SEO Description",
  "Company Website",
  "Company LinkedIn",
  "Company LinkedIn Followers",
  "Company X (Twitter)",
  "Company Facebook",
  "Company Instagram",
  "Company Type",
  "Company Number Of Locations",
  "Company Location",
  "Company Country",
  "Company State",
  "Company City",
  "Company Primary Phone",
  "Company Founding Year",
  "Company Annual Revenue",
  "Company Total Funding",
  "Company Last Funding Type",
  "Company Last Funding Amount",
  "Company Last Funding Date",
  "Company AI Ark account ID",
  "Company Last Updated",
];

const COMPANIES = [
  {
    name: "Sparks Research, Inc.",
    domain: "sparksresearch.com",
    website: "https://www.sparksresearch.com",
    industry: "market research",
    tags: "market research, analytics, business intelligence",
    empRange: "51-200",
    size: "110",
    country: "United States",
    location: "Clemson, South Carolina, United States",
    desc: "Full-service market research and consulting firm helping B2B leaders turn insights into action.",
  },
  {
    name: "Northwind Analytics LLC",
    domain: "northwind.io",
    website: "https://northwind.io/about",
    industry: "business consulting and services",
    tags: "consulting, market insights, advisory",
    empRange: "51-200",
    size: "145",
    country: "Canada",
    location: "Toronto, Ontario, Canada",
    desc: "Market insights and strategy consulting firm serving North American enterprise clients.",
  },
  {
    name: "Acme Consulting - Powered by AI",
    domain: "acmeconsulting.com",
    website: "http://www.acmeconsulting.com",
    industry: "it services and it consulting",
    tags: "consulting, professional services, analytics",
    empRange: "51-200",
    size: "88",
    country: "United States",
    location: "Austin, Texas, United States",
    desc: "Professional services and consulting practice focused on revenue optimization.",
  },
  {
    name: "TFWW, Inc (TForce Worldwide)",
    domain: "tforceworldwide.com",
    website: "https://tforceworldwide.com",
    industry: "truck transportation",
    tags: "logistics, freight, shipping",
    empRange: "201-500",
    size: "310",
    country: "United States",
    location: "Dallas, Texas, United States",
    desc: "Third-party logistics and freight brokerage services.",
  },
  {
    name: "Titan Construction Corp.",
    domain: "titanbuild.com",
    website: "https://titanbuild.com",
    industry: "construction",
    tags: "commercial building, contracting",
    empRange: "501-1000",
    size: "680",
    country: "United States",
    location: "Chicago, Illinois, United States",
    desc: "Commercial construction and civil infrastructure contractor.",
  },
  {
    name: "EuroResearch GmbH",
    domain: "euroresearch.de",
    website: "https://www.euroresearch.de",
    industry: "market research",
    tags: "market research, consulting, europe",
    empRange: "101-200",
    size: "156",
    country: "Germany",
    location: "Berlin, Germany",
    desc: "European market research and strategic advisory firm.",
  },
];

const TITLES = [
  "Chief Marketing Officer",
  "Director of Sales",
  "VP of Strategy",
  "Sales Manager",
  "Chief Marketing Officer (CMO)",
  "Regional Sales Manager",
  "Marketing Intern",
  "Software Engineer",
  "HR Coordinator",
  "",
];

const FIRST_NAMES = [
  "John",
  "Dr. Mary Ann",
  "Prof. Jane",
  "🔥 Alex",
  "Mr.Rahul",
  "Drew",
  "Sirius",
  "Jean-Luc",
  "José",
  "Sarah",
];

const LAST_NAMES = [
  "Smith",
  "O'Brien",
  "Ochoa Guillén",
  "Diaz Mondragón",
  "Berman ★",
  "Woods",
  "Johnson",
  "Patel",
];

function parseArgs() {
  let rows = 50_000;
  let out = "synthetic-50k-leads.csv";
  for (const arg of process.argv.slice(2)) {
    if (arg.startsWith("--rows=")) {
      const n = Number.parseInt(arg.slice(7), 10);
      if (Number.isFinite(n) && n > 0) rows = n;
    } else if (arg.startsWith("--out=")) {
      out = arg.slice(6);
    }
  }
  return { rows, out: path.resolve(process.cwd(), out) };
}

async function main() {
  const { rows, out } = parseArgs();
  const start = Date.now();
  const stream = createWriteStream(out, { encoding: "utf8" });

  stream.write(UTF8_BOM);
  stream.write(formatCsvRow(HEADERS));

  for (let i = 1; i <= rows; i++) {
    const baseCompany = COMPANIES[i % COMPANIES.length]!;
    const companyVariant = i % 53; // coprime to 6 -> 318 unique companies across 50k leads
    const companyDomain =
      companyVariant === 0
        ? baseCompany.domain
        : `${companyVariant}-${baseCompany.domain}`;
    const company = {
      ...baseCompany,
      name:
        companyVariant === 0
          ? baseCompany.name
          : `${baseCompany.name.replace(/^(TFWW, Inc \(TForce Worldwide\))$/, "TForce Worldwide Inc.")} Group ${companyVariant}`,
      domain: companyDomain,
      website: `https://www.${companyDomain}`,
    };
    const baseTitle = TITLES[i % TITLES.length]!;
    const titleVariant = i % 7; // coprime to 10 -> ~64 distinct normalized titles
    const title =
      baseTitle === "" || titleVariant === 0
        ? baseTitle
        : `${baseTitle} - Region ${titleVariant}`;
    const first = FIRST_NAMES[i % FIRST_NAMES.length]!;
    const last = LAST_NAMES[i % LAST_NAMES.length]!;

    let email: string;
    const mod = i % 25;
    if (mod === 0) {
      email = ""; // 4% blank
    } else if (mod === 1) {
      email = i % 2 === 0 ? "not-an-email" : "bad@label"; // 4% malformed
    } else if (mod === 2 && i > 50) {
      email = `lead10@${company.domain}`; // ~4% duplicates
    } else if (mod === 3) {
      email = `user${i}@gmail.com`; // 4% personal
    } else if (mod === 4) {
      email = `user${i}@otherco.com`; // 4% domain mismatch
    } else {
      email = `lead${i}@${company.domain}`;
    }

    const row = new Array<string>(HEADERS.length).fill("");
    row[0] = first;
    row[1] = last;
    row[2] = `${first} ${last}`;
    row[3] = title;
    row[4] = company.name;
    row[5] = email;
    row[9] = company.location;
    row[10] = company.country;
    row[18] = company.name;
    row[20] = company.empRange;
    row[21] = company.size;
    row[23] = company.industry;
    row[24] = company.tags;
    row[26] = company.desc;
    row[28] = company.website;
    row[36] = company.location;
    row[37] = company.country;

    const ok = stream.write(formatCsvRow(row));
    if (!ok) {
      await new Promise<void>((resolve) => stream.once("drain", resolve));
    }
  }

  await new Promise<void>((resolve, reject) => {
    stream.end(() => resolve());
    stream.on("error", reject);
  });

  console.log(
    `Generated ${rows.toLocaleString()} rows at ${out} in ${((Date.now() - start) / 1000).toFixed(2)}s`,
  );
}

main().catch((err) => {
  console.error("Failed to generate CSV:", err);
  process.exit(1);
});
