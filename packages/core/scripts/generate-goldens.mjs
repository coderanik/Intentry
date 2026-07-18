// Regenerates the golden fixtures for the claim compiler from the fixed
// sample claims. Run via: pnpm --filter @intentry/core generate:goldens
import { mkdirSync, writeFileSync } from "node:fs";
import { compileClaim } from "../dist/compile/compile-claim.js";
import {
  CLAIM_KINDS,
  TARGET_LANGUAGES,
} from "../dist/compile/compiled-test.js";
import { sampleClaims } from "../dist/compile/sample-claims.js";

const fixturesDir = new URL("../src/compile/__fixtures__/", import.meta.url);
mkdirSync(fixturesDir, { recursive: true });

for (const language of TARGET_LANGUAGES) {
  for (const kind of CLAIM_KINDS) {
    const compiled = compileClaim(sampleClaims[kind], language);
    if (compiled.status !== "compiled") {
      throw new Error(
        `sample ${kind} claim failed to compile to ${language}: ${compiled.reason}`,
      );
    }
    const fixture = new URL(`${kind}.${language}.golden`, fixturesDir);
    writeFileSync(fixture, compiled.code);
    console.log(`wrote ${kind}.${language}.golden (${compiled.fileName})`);
  }
}
