import { describe, expect, it } from "vitest";
import { isBlankEmail, partitionDuplicateEmails, validateEmail } from "@/lib/rules";

describe("email validation and deduplication", () => {
  it("detects blank emails", () => {
    expect(isBlankEmail("")).toBe(true);
    expect(isBlankEmail("   \t  ")).toBe(true);
    expect(isBlankEmail(null)).toBe(true);
    expect(isBlankEmail(undefined)).toBe(true);
    expect(isBlankEmail("a@b.com")).toBe(false);
  });

  it("validates well-formed emails and normalizes case and whitespace", () => {
    const res = validateEmail("  Jane.Doe+tag@Acme.CO.UK  ");
    expect(res).toEqual({
      valid: true,
      emailNorm: "jane.doe+tag@acme.co.uk",
      emailDomain: "acme.co.uk",
    });
  });

  it("rejects malformed emails per every rule in Section 7.2", () => {
    const invalidCases = [
      "not-an-email",
      "a@b",
      "b@b",
      "user@@acme.com",
      "john doe@acme.com",
      "a@acme.com,b@acme.com",
      "a@acme.com;b@acme.com",
      "John <john@acme.com>",
      "@acme.com",
      `${"a".repeat(65)}@acme.com`,
      ".john@acme.com",
      "john.@acme.com",
      "jo..hn@acme.com",
      "john@.acme.com",
      "john@acme..com",
      "john@-acme.com",
      "john@acme-.com",
      `john@${"a".repeat(64)}.com`,
      "john@acme.c",
      "john@acme.123",
      `${"a".repeat(60)}@${"b".repeat(190)}.com`,
    ];

    for (const email of invalidCases) {
      const res = validateEmail(email);
      expect(res.valid, `Expected ${email} to be invalid`).toBe(false);
      if (!res.valid) {
        expect(res.kind).toBe("malformed");
      }
    }
  });

  it("deduplicates valid emails keeping the lowest row number", () => {
    const { kept, duplicates } = partitionDuplicateEmails([
      { rowNumber: 18, emailNorm: "duplicate@acme.com" },
      { rowNumber: 2, emailNorm: "duplicate@acme.com" },
      { rowNumber: 26, emailNorm: "duplicate@acme.com" },
      { rowNumber: 5, emailNorm: "unique@acme.com" },
    ]);

    expect(kept.map((r) => r.rowNumber)).toEqual([2, 5]);
    expect(duplicates.map((r) => r.rowNumber)).toEqual([18, 26]);
  });
});
