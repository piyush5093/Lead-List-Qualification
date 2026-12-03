import dotenv from "dotenv";
import { closeDb } from "../src/db";
import { runTick } from "../src/lib/pipeline";

dotenv.config({ path: ".env.local" });
dotenv.config();

async function main() {
  const campaignId = process.argv[2];
  if (!campaignId) {
    console.error("Usage: npm run worker -- <campaignId>");
    process.exit(1);
  }

  console.log(`Starting local worker for campaign ${campaignId}`);
  const start = Date.now();

  while (true) {
    const result = await runTick(campaignId, 45_000);
    console.log(
      `[worker] stage=${result.stage} status=${result.status} done=${result.stageDone}/${result.stageTotal} leased=${result.acquiredLease}`,
    );

    if (result.completed) {
      console.log(`Campaign ${campaignId} completed in ${((Date.now() - start) / 1000).toFixed(2)}s`);
      break;
    }
    if (result.paused) {
      console.log(`Campaign ${campaignId} paused at stage=${result.stage}`);
      break;
    }
    if (result.failed) {
      console.error(`Campaign ${campaignId} failed: ${result.errorMessage}`);
      process.exitCode = 1;
      break;
    }
    if (!result.acquiredLease) {
      console.log("Lease held by another worker; waiting 2s...");
      await new Promise((r) => setTimeout(r, 2000));
    }
  }

  await closeDb();
}

main().catch(async (err) => {
  console.error("Worker error:", err);
  await closeDb();
  process.exit(1);
});
