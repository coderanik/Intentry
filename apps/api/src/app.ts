import Fastify from "fastify";
import { registerCliRoutes } from "./routes/cli.js";
import { registerDashboardRoutes } from "./routes/dashboard.js";
import { registerVerificationRoutes } from "./routes/verification.js";

export function buildApp() {
  const app = Fastify({ logger: true });

  app.get("/health", async () => ({ status: "ok", service: "api" }));

  registerVerificationRoutes(app);
  registerDashboardRoutes(app);
  registerCliRoutes(app);

  return app;
}
