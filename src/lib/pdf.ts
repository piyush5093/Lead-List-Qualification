import { extractText } from "unpdf";

export async function extractPdfText(buffer: Buffer): Promise<{
  text: string;
  totalPages: number;
}> {
  const uint8 = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const result = await extractText(uint8, { mergePages: true });
  const text = result.text.trim();
  return {
    text,
    totalPages: result.totalPages,
  };
}
