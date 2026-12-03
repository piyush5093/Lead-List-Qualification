import { describe, expect, it } from "vitest";
import {
  cleanCompanyName,
  cleanPersonFirstName,
  cleanPersonLastName,
} from "@/lib/rules";

describe("person name cleaning", () => {
  it("passes every Section 7.6C first-name example", () => {
    expect(cleanPersonFirstName("Dr. Mary Ann")).toBe("Mary");
    expect(cleanPersonFirstName("Dr. Jane")).toBe("Jane");
    expect(cleanPersonFirstName("Prof. John")).toBe("John");
    expect(cleanPersonFirstName("Jane Smith")).toBe("Jane Smith");
    expect(cleanPersonFirstName("🔥 John Smith")).toBe("John");
    expect(cleanPersonFirstName("Mr.Rahul")).toBe("Rahul");
    expect(cleanPersonFirstName("Drew")).toBe("Drew");
    expect(cleanPersonFirstName("Sirius")).toBe("Sirius");
    expect(cleanPersonFirstName("Jean-Luc")).toBe("Jean-Luc");
    expect(cleanPersonFirstName("O'Brien")).toBe("O'Brien");
  });

  it("handles repeated prefixes, attached dots, whitespace-only normalization, and full-name derivation", () => {
    expect(cleanPersonFirstName("Dr. Prof. Jane Doe")).toBe("Jane");
    expect(cleanPersonFirstName("Dr.John")).toBe("John");
    expect(cleanPersonFirstName("Professor Mary")).toBe("Mary");
    expect(cleanPersonFirstName("Mrs. Claire Ann")).toBe("Claire");
    expect(cleanPersonFirstName("Ms Sarah Connor")).toBe("Sarah");
    expect(cleanPersonFirstName("Miss Emily Rose")).toBe("Emily");
    expect(cleanPersonFirstName("Sir Elton John")).toBe("Elton");
    // Whitespace-only normalization does NOT truncate multi-word first names
    expect(cleanPersonFirstName("  Jane   Smith  ")).toBe("Jane Smith");
    // Deriving from full_name when first_name is empty
    expect(cleanPersonFirstName("", "Dr. Mary Ann")).toBe("Mary");
    expect(cleanPersonFirstName(null, "Jane Smith")).toBe("Jane");
    expect(cleanPersonFirstName("   ", "🔥 John Smith")).toBe("John");
    // Unicode letters and combining marks preserved
    expect(cleanPersonFirstName("לימור")).toBe("לימור");
    expect(cleanPersonFirstName("José ★ Maria")).toBe("José");
  });

  it("cleans decorative symbols from last names while preserving Unicode accents and hyphens", () => {
    expect(cleanPersonLastName("Ochoa Guillén")).toBe("Ochoa Guillén");
    expect(cleanPersonLastName("Diaz Mondragón")).toBe("Diaz Mondragón");
    expect(cleanPersonLastName("שלום")).toBe("שלום");
    expect(cleanPersonLastName("O'Brien-Smith ★")).toBe("O'Brien-Smith");
    expect(cleanPersonLastName("Doe™ 🚀")).toBe("Doe");
  });
});

describe("company name cleaning", () => {
  it("passes every Section 7.6C company-name example", () => {
    expect(cleanCompanyName("Forceget Supply Chain Logistics - Powered by AI")).toBe(
      "Forceget Supply Chain Logistics",
    );
    expect(cleanCompanyName("TFWW, Inc (TForce Worldwide)")).toBe("TForce Worldwide");
    expect(cleanCompanyName("Acme Inc")).toBe("Acme");
    expect(cleanCompanyName("Northwind LLC")).toBe("Northwind");
    expect(cleanCompanyName("Example Ltd.")).toBe("Example");
    expect(cleanCompanyName("Acme Pte Ltd")).toBe("Acme");
    expect(cleanCompanyName("Foo Co., Ltd.")).toBe("Foo");
    expect(cleanCompanyName("AT&T")).toBe("AT&T");
  });

  it("handles headlines, hyphens inside words, international suffixes, parentheses, and symbols", () => {
    expect(cleanCompanyName("Coca-Cola")).toBe("Coca-Cola");
    expect(cleanCompanyName("Quantum Outsourcing Group®")).toBe("Quantum Outsourcing Group");
    expect(cleanCompanyName("Quarry (now Marketbridge)")).toBe("Quarry");
    expect(cleanCompanyName("BTA - Business Technology Architects")).toBe("BTA");
    expect(cleanCompanyName("Acme | Enterprise AI Solutions")).toBe("Acme");
    expect(cleanCompanyName("Acme — Next Gen Platform")).toBe("Acme");
    expect(cleanCompanyName("Acme • Cloud Leaders")).toBe("Acme");
    expect(cleanCompanyName("Example Pvt Ltd")).toBe("Example");
    expect(cleanCompanyName("Example Private Limited")).toBe("Example");
    expect(cleanCompanyName("Example L.L.C.")).toBe("Example");
    expect(cleanCompanyName("Example GmbH")).toBe("Example");
    expect(cleanCompanyName("Example S.A.")).toBe("Example");
    expect(cleanCompanyName("Example B.V.")).toBe("Example");
    expect(cleanCompanyName("Example N.V.")).toBe("Example");
    expect(cleanCompanyName("Example Pty Ltd")).toBe("Example");
    expect(cleanCompanyName("Example Sdn Bhd")).toBe("Example");
    expect(cleanCompanyName("Example K.K.")).toBe("Example");
    expect(cleanCompanyName("Example SARL")).toBe("Example");
    expect(cleanCompanyName("Example SAS")).toBe("Example");
    expect(cleanCompanyName("Example PLC")).toBe("Example");
    expect(cleanCompanyName("Example AG")).toBe("Example");
    // Whole-token matching and non-empty guard
    expect(cleanCompanyName("OtherCo")).toBe("OtherCo");
    expect(cleanCompanyName("Mag")).toBe("Mag");
    expect(cleanCompanyName("Inc")).toBe("Inc");
  });
});
