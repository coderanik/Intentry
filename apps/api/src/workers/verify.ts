import { loadModelConfig } from "@intentry/core";
import { Worker } from "bullmq";
import {
  createRedisConnection,
  VERIFICATION_QUEUE_NAME,
  type VerificationJobData,
} from "../queue.js";
import {
  runVerification,
  type VerificationSummary,
} from "../verification/pipeline.js";

loadModelConfig();

const worker = new Worker<VerificationJobData, VerificationSummary>(
  VERIFICATION_QUEUE_NAME,
  async (job) => runVerification(job.data),
  { connection: createRedisConnection(), concurrency: 1 },
);

worker.on("completed", (job, summary) => {
  const counts = summary.outcomes.reduce<Record<string, number>>(
    (acc, outcome) => {
      acc[outcome.result] = (acc[outcome.result] ?? 0) + 1;
      return acc;
    },
    {},
  );
  console.log(
    `[verify] job ${job.id ?? "?"} done for ${summary.repositoryId}@${summary.commitSha.slice(0, 12)}: ` +
      `${summary.outcomes.length} claim(s) ${JSON.stringify(counts)}`,
  );
});

worker.on("failed", (job, error) => {
  console.error(`[verify] job ${job?.id ?? "?"} failed: ${error.message}`);
});

console.log(`[verify] worker listening on queue "${VERIFICATION_QUEUE_NAME}"`);

async function shutdown(): Promise<void> {
  console.log("[verify] shutting down...");
  await worker.close();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
