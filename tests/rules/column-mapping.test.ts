import { describe, expect, it } from "vitest";
import {
  autoMapHeaders,
  extractCompanyOtherInfo,
  extractMappedLeadFields,
  normalizeHeader,
} from "@/lib/rules";

describe("column mapping", () => {
  it("normalizes headers by lowercasing and stripping non-alphanumerics", () => {
    expect(normalizeHeader("First Name")).toBe("firstname");
    expect(normalizeHeader("Work Email Address!")).toBe("workemailaddress");
    expect(normalizeHeader("Company_Employee-Count")).toBe("companyemployeecount");
  });

  it("maps the real 49-column sample CSV header set accurately", () => {
    const sampleHeaders = [
      "First Name",
      "Last Name",
      "Full Name",
      "Title",
      "Organization",
      "Email",
      "Location",
      "Country",
      "Company Name",
      "Company Name for Emails",
      "Company Employee Count",
      "Company Size",
      "Company Industry",
      "Company Industry Tags",
      "Company Product and Services",
      "Company Description",
      "Company SEO Description",
      "Company Website",
      "Company Location",
      "Company Country",
    ];

    const { mapping, missingRequired } = autoMapHeaders(sampleHeaders);
    expect(missingRequired).toEqual([]);
    expect(mapping.email).toBe("Email");
    expect(mapping.first_name).toBe("First Name");
    expect(mapping.last_name).toBe("Last Name");
    expect(mapping.full_name).toBe("Full Name");
    expect(mapping.job_title).toBe("Title");
    expect(mapping.company_name).toBe("Company Name");
    expect(mapping.company_domain).toBe("Company Website");
    expect(mapping.industry).toBe("Company Industry");
    expect(mapping.employee_count).toBe("Company Employee Count");
    expect(mapping.location).toBe("Company Location");
    expect(mapping.description).toBe("Company Description");

    const row = {
      Email: "yev@terasky.com",
      "First Name": "Yev",
      "Last Name": "Berman",
      "Full Name": "Yev Berman",
      Title: "Director of Sales Engineering",
      Organization: "TeraSky",
      "Company Name": "TeraSky",
      "Company Name for Emails": "Terasky",
      "Company Employee Count": "201-500",
      "Company Size": "139",
      "Company Industry": "it services and it consulting",
      "Company Industry Tags": "consulting, cloud infrastructure",
      "Company Description": "Enterprise AI partner",
      "Company Website": "http://www.terasky.com",
      Location: "Israel, Asia",
      "Company Location": "New York, United States",
      "Company Country": "United States",
    };

    const mapped = extractMappedLeadFields(row, mapping);
    expect(mapped.companyName).toBe("TeraSky");
    expect(mapped.employeeCount).toBe("201-500");
    expect(mapped.location).toBe("New York, United States");

    const otherInfo = extractCompanyOtherInfo(row, mapping);
    expect(otherInfo["Company Size"]).toBe("139");
    expect(otherInfo["Company Industry Tags"]).toBe("consulting, cloud infrastructure");
    expect(otherInfo["Company Country"]).toBe("United States");
  });

  it("blocks with missing email error when no email header is present", () => {
    const { mapping, missingRequired } = autoMapHeaders(["First Name", "Company", "Title"]);
    expect(mapping.email).toBeNull();
    expect(missingRequired).toEqual(["email"]);
  });

  it("maps standard aliases like Work Email, Position, Account, Domain, Headcount", () => {
    const { mapping, missingRequired } = autoMapHeaders([
      "Work Email",
      "Given Name",
      "Surname",
      "Position",
      "Account",
      "Domain",
      "Headcount",
      "HQ Location",
      "About",
    ]);
    expect(missingRequired).toEqual([]);
    expect(mapping.email).toBe("Work Email");
    expect(mapping.first_name).toBe("Given Name");
    expect(mapping.last_name).toBe("Surname");
    expect(mapping.job_title).toBe("Position");
    expect(mapping.company_name).toBe("Account");
    expect(mapping.company_domain).toBe("Domain");
    expect(mapping.employee_count).toBe("Headcount");
    expect(mapping.location).toBe("HQ Location");
    expect(mapping.description).toBe("About");
  });
});
