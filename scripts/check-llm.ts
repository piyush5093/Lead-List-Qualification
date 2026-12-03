import dotenv from "dotenv";
import { z } from "zod";
import { chatJson } from "../src/lib/llm";

dotenv.config({ path: ".env.local" });
dotenv.config();

const TestSchema = z.object({
  ok: z.boolean(),
  reply: z.string(),
});

async function main() {
  console.log("Testing LLM_PROVIDER =", process.env.LLM_PROVIDER);
  console.log("Testing LLM_BASE_URL =", process.env.LLM_BASE_URL);
  console.log("Testing LLM_MODEL =", process.env.LLM_MODEL);

  const res = await chatJson(
    [
      {
        role: "system",
        content: 'Return ONLY JSON matching {"ok": true, "reply": "..."}',
      },
      { role: "user", content: "Reply with ok=true and a short greeting." },
    ],
    TestSchema,
    { maxAttempts: 1 },
  );
  console.log("Success:", res);
}

main().catch((err) => {
  console.error("LLM check failed:", err instanceof Error ? err.message : err);
  if (err && typeof err === "object" && "status" in err) {
    console.error("Status:", (err as { status?: number }).status);
  }
  process.exit(1);
});
