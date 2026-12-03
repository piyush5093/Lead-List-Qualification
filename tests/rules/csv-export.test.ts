import { describe, expect, it } from "vitest";
import {
  buildExportFilename,
  buildExportHeaders,
  buildQualifiedCsvRowCells,
  escapeCsvCell,
  formatCsvRow,
} from "@/lib/rules";

describe("CSV export helpers", () => {
  it("escapes RFC 4180 quotes, commas, and newlines properly", () => {
    expect(escapeCsvCell("plain")).toBe("plain");
    expect(escapeCsvCell("Acme, Inc.")).toBe('"Acme, Inc."');
    expect(escapeCsvCell('Said "Hello"')).toBe('"Said ""Hello"""');
    expect(escapeCsvCell("line1\nline2")).toBe('"line1\nline2"');
    expect(formatCsvRow(["a", "b,c", 'd"e'])).toBe('a,"b,c","d""e"\r\n');
  });

  it("preserves original column order, replaces cleaned fields & lowercased email, and appends fit columns", () => {
    const headers = ["First Name", "Last Name", "Email", "Company Name", "Custom Col"];
    const exportHeaders = buildExportHeaders(headers);
    expect(exportHeaders).toEqual([
      "First Name",
      "Last Name",
      "Email",
      "Company Name",
      "Custom Col",
      "company_fit",
      "title_fit",
    ]);

    const cells = buildQualifiedCsvRowCells(
      headers,
      {
        raw: {
          "First Name": "Dr. Jane",
          "Last Name": "Doe ★",
          Email: "JANE@ACME.COM",
          "Company Name": "Acme, Inc.",
          "Custom Col": "VIP",
        },
        email: "JANE@ACME.COM",
        emailNorm: "jane@acme.com",
        firstName: "Dr. Jane",
        firstNameClean: "Jane",
        lastName: "Doe ★",
        lastNameClean: "Doe",
        companyName: "Acme, Inc.",
        companyNameClean: "Acme",
        companyFit: "fit",
        titleFit: "fit",
      },
      {
        email: "Email",
        first_name: "First Name",
        last_name: "Last Name",
        company_name: "Company Name",
      },
    );

    expect(cells).toEqual(["Jane", "Doe", "jane@acme.com", "Acme", "VIP", "fit", "fit"]);
  });

  it("builds safe export filenames", () => {
    expect(buildExportFilename("Honeybadger – Tech Companies")).toBe(
      "honeybadger-tech-companies-qualified-leads.csv",
    );
  });
});
