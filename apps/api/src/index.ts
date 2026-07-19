import { loadModelConfig } from "@intentry/core";
import { buildApp } from "./app.js";

// Fail fast if VERIFIER_MODEL_MAP maps a provider to itself.
loadModelConfig();

const app = buildApp();
const port = Number(process.env.API_PORT ?? 3001);

try {
  await app.listen({ host: "0.0.0.0", port });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
