#!/usr/bin/env node
import { Command } from "commander";
import { runExtract } from "./commands/extract.js";
import { runInit } from "./commands/init.js";
import { runReport } from "./commands/report.js";
import { runVerify } from "./commands/verify.js";

const program = new Command()
  .name("intentry")
  .description(
    "Standalone Intentry CLI — register a repo, extract claims, verify locally, and report status",
  )
  .version("0.1.0");

program
  .command("init")
  .description(
    "Register the current repo with the API and write .intentry/config.json",
  )
  .option(
    "--api-url <url>",
    "Intentry API base URL",
    process.env.INTENTRY_API_URL,
  )
  .option(
    "--language <lang>",
    "Default target language (typescript | python)",
    "typescript",
  )
  .option("--owner <owner>", "Override detected owner")
  .option("--name <name>", "Override detected repository name")
  .action(
    async (options: {
      apiUrl?: string;
      language?: string;
      owner?: string;
      name?: string;
    }) => {
      await runInit(options);
    },
  );

program
  .command("extract")
  .description("Run claim extraction for a commit (default: HEAD) via the API")
  .option("--commit <sha>", "Commit SHA or rev to extract from", "HEAD")
  .action(async (options: { commit?: string }) => {
    await runExtract(options);
  });

program
  .command("verify")
  .description(
    "Run verification locally and synchronously (no queue) against the working tree",
  )
  .option("--all", "Verify all active claims (default)")
  .option("--claim <id>", "Verify a single claim by id")
  .option("--commit <sha>", "Commit SHA to verify against", "HEAD")
  .action(
    async (options: { all?: boolean; claim?: string; commit?: string }) => {
      await runVerify({
        all: options.all ?? !options.claim,
        claim: options.claim,
        commit: options.commit,
      });
    },
  );

program
  .command("report")
  .description(
    "Pull current claim status from the API and print a markdown summary",
  )
  .action(async () => {
    await runReport();
  });

program
  .command("status")
  .description("Check that the CLI is available")
  .action(() => {
    console.log("Intentry CLI is ready.");
  });

try {
  await program.parseAsync(process.argv);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Error: ${message}`);
  process.exitCode = 1;
}
