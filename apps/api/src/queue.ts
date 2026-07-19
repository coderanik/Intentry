import { Queue } from "bullmq";
import { Redis } from "ioredis";

export const VERIFICATION_QUEUE_NAME = "verification-runs";

export interface VerificationJobData {
  repositoryId: string;
  commitSha: string;
}

export function createRedisConnection(): Redis {
  const url = process.env.REDIS_URL ?? "redis://localhost:6379";
  // BullMQ requires maxRetriesPerRequest to be null for blocking commands.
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
