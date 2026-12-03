import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { extractPdfText } from "@/lib/pdf";

describe("PDF text extraction", () => {
  it("extracts text cleanly from the assignment ICP PDF", async () => {
    const pdfPath = path.resolve(
      import.meta.dirname,
      "../docs/assignment/Roister_ICP_v5_market_research_segment.pdf",
    );
    const bytes = await readFile(pdfPath);
    const { text, totalPages } = await extractPdfText(bytes);

    expect(totalPages).toBe(2);
    expect(text).toContain("Market Research & Consulting Firms");
    expect(text).toContain("Chief Marketing Officer");
    expect(text).toContain("Director of Sales");
    expect(text).toContain("51-100");
  });
});
