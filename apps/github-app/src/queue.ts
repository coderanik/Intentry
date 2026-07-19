import { Queue } from "bullmq";
import { Redis } from "ioredis";

export const VERIFICATION_QUEUE_NAME = "verification-runs";

export interface VerificationJobData {
  repositoryId: string;
  commitSha: string;
}

export function createRedisConnection(): Redis {
  const url = process.env.REDIS_URL ?? "redis://localhost:6379";
  return new Redis(url, { maxRetriesPerRequest: null });
}

let queue: Queue<VerificationJobData> | undefined;

export function getVerificationQueue(): Queue<VerificationJobData> {
  queue ??= new Queue<VerificationJobData>(VERIFICATION_QUEUE_NAME, {
    connection: createRedisConnection(),
  });
  return queue;
}

export async function enqueueVerificationRun(
  data: VerificationJobData,
): Promise<string> {
  const job = await getVerificationQueue().add("verify", data, {
    removeOnComplete: { count: 100 },
    removeOnFail: { count: 500 },
  });
  return job.id ?? "unknown";
}

/**
 * Blocks until the verification worker finishes the job, or until timeoutMs
 * elapses. Used so PR comments/check runs reflect post-run claim status.
 */
export async function waitForVerificationJob(
  jobId: string,
  timeoutMs = Number.parseInt(
    process.env.VERIFY_WAIT_TIMEOUT_MS ?? "120000",
    10,
  ),
): Promise<void> {
  const { QueueEvents } = await import("bullmq");
  const events = new QueueEvents(VERIFICATION_QUEUE_NAME, {
    connection: createRedisConnection(),
  });
  try {
    const job = await getVerificationQueue().getJob(jobId);
    if (!job) {
      return;
    }
    await job.waitUntilFinished(events, timeoutMs);
  } finally {
    await events.close();
  }
}
