/**
 * Probot entrypoint. Credentials come exclusively from the environment:
 * - APP_ID
 * - PRIVATE_KEY (PEM; use \n for newlines in a single-line env value)
 * - WEBHOOK_SECRET (used by Probot for HMAC signature verification)
 *
 * Never hardcode the private key in source or fixtures committed as real keys.
 */
export { createIntentryGitHubApp } from "./app.js";
export { default } from "./app.js";
