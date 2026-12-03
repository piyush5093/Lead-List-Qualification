import { describe, expect, it } from "vitest";
import { checkDomainMatch, isPersonalEmail } from "@/lib/rules";

describe("personal email and domain matching", () => {
  it("flags public mailbox providers as personal unless company domain matches provider", () => {
    expect(isPersonalEmail("gmail.com", "https://acme.com")).toBe(true);
    expect(isPersonalEmail("googlemail.com", "acme.com")).toBe(true);
    expect(isPersonalEmail("yahoo.com", "acme.com")).toBe(true);
    expect(isPersonalEmail("ymail.com", "acme.com")).toBe(true);
    expect(isPersonalEmail("hotmail.com", "acme.com")).toBe(true);
    expect(isPersonalEmail("outlook.com", "acme.com")).toBe(true);
    expect(isPersonalEmail("live.com", "acme.com")).toBe(true);
    expect(isPersonalEmail("msn.com", "acme.com")).toBe(true);
    expect(isPersonalEmail("icloud.com", "acme.com")).toBe(true);
    expect(isPersonalEmail("me.com", "acme.com")).toBe(true);
    expect(isPersonalEmail("aol.com", "acme.com")).toBe(true);
    expect(isPersonalEmail("protonmail.com", "acme.com")).toBe(true);
    expect(isPersonalEmail("proton.me", "acme.com")).toBe(true);

    // Exception: company domain IS the email provider domain
    expect(isPersonalEmail("gmail.com", "gmail.com")).toBe(false);
    expect(isPersonalEmail("gmail.com", "https://www.gmail.com/")).toBe(false);
    expect(isPersonalEmail("acme.com", "acme.com")).toBe(false);
  });

  it("matches every row in the Section 7.6B required table", () => {
    // 1. jane@gmail.com | acme.com -> Drop (personal)
    expect(isPersonalEmail("gmail.com", "acme.com")).toBe(true);

    // 2. jane@gmail.com | gmail.com -> Keep
    expect(isPersonalEmail("gmail.com", "gmail.com")).toBe(false);
    expect(checkDomainMatch("gmail.com", "gmail.com", "Gmail").match).toBe(true);

    // 3. lee@otherco.com | acme.com -> Drop (domain mismatch)
    expect(isPersonalEmail("otherco.com", "acme.com")).toBe(false);
    expect(checkDomainMatch("otherco.com", "acme.com", "Acme Inc").match).toBe(false);

    // 4. pat@acme.io | acme.com -> Keep
    expect(checkDomainMatch("acme.io", "acme.com", "Acme Inc").match).toBe(true);

    // 5. john@acme.com | acme.com -> Keep
    expect(checkDomainMatch("acme.com", "acme.com", "Acme Inc").match).toBe(true);

    // 6. sam@mail.acme.com | acme.com -> Keep (subdomain)
    expect(checkDomainMatch("mail.acme.com", "acme.com", "Acme Inc").match).toBe(true);

    // 7. sam@acme.co.uk | https://www.acme.com/about -> Keep (multi-part public suffix + URL)
    expect(
      checkDomainMatch("acme.co.uk", "https://www.acme.com/about", "Acme Ltd").match,
    ).toBe(true);
  });

  it("ignores hyphens and falls back to company name only when company domain is missing", () => {
    expect(checkDomainMatch("acme.com", "https://www.ac-me.com/contact", "Acme").match).toBe(true);
    expect(checkDomainMatch("northwind.com", null, "Northwind LLC").match).toBe(true);
    expect(checkDomainMatch("other.com", null, "Northwind LLC").match).toBe(false);
    // When company domain IS present and mismatches, do not override with company name fallback
    expect(checkDomainMatch("acme.com", "otherco.com", "Acme Inc").match).toBe(false);
  });
});
