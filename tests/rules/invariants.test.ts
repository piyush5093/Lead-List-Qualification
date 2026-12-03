import { describe, expect, it } from "vitest";
import { checkFunnelInvariants, normalizeCompanyKey, normalizeTitleKey } from "@/lib/rules";

describe("funnel invariants and normalization keys", () => {
  it("validates balanced funnel counts", () => {
    const res = checkFunnelInvariants({
      totalImported: 12430,
      droppedBlank: 284,
      droppedMalformed: 71,
      droppedDuplicate: 173,
      remainingAfterPreprocessing: 11902,
      companyFit: 8764,
      companyNoFit: 3138,
      titleFit: 6921,
      titleNoFit: 1843,
      droppedPersonalEmail: 432,
      droppedDomainMismatch: 519,
      finalQualified: 5970,
    });
    expect(res.valid).toBe(true);
    expect(res.violations).toEqual([]);
  });

  it("reports specific violations when any stage balance breaks", () => {
    const res = checkFunnelInvariants({
      totalImported: 100,
      droppedBlank: 10,
      droppedMalformed: 5,
      droppedDuplicate: 5,
      remainingAfterPreprocessing: 79,
      companyFit: 50,
      companyNoFit: 29,
      titleFit: 30,
      titleNoFit: 20,
      droppedPersonalEmail: 5,
      droppedDomainMismatch: 5,
      finalQualified: 20,
    });
    expect(res.valid).toBe(false);
    expect(res.violations).toHaveLength(1);
    expect(res.violations[0]).toContain("Preprocessing invariant failed");
  });

  it("normalizes company_key and title_key consistently", () => {
    expect(normalizeCompanyKey("https://www.Acme.com/about", "Acme Inc")).toBe("dom:acme.com");
    expect(normalizeCompanyKey("http://acme.com/", "Acme LLC")).toBe("dom:acme.com");
    expect(normalizeCompanyKey("", "Northwind LLC")).toBe("name:northwind");
    expect(normalizeCompanyKey("https://linktr.ee/filtec", "FILTEC")).toBe("name:filtec");
    expect(normalizeTitleKey("  Director  of   Sales  ")).toBe("director of sales");
  });
});
