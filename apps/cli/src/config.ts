import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";

export const CONFIG_DIR = ".intentry";
export const CONFIG_FILE = "config.json";

export interface IntentryConfig {
  apiUrl: string;
  repositoryId: string;
  owner: string;
  name: string;
  defaultTargetLanguage: "typescript" | "python";
}

export function configPath(cwd = process.cwd()): string {
  return join(cwd, CONFIG_DIR, CONFIG_FILE);
}

export async function loadConfig(cwd = process.cwd()): Promise<IntentryConfig> {
  const path = configPath(cwd);
  if (!existsSync(path)) {
    throw new Error(
      `No ${CONFIG_DIR}/${CONFIG_FILE} found. Run \`intentry init\` in the repository root first.`,
    );
  }
  const raw = JSON.parse(await readFile(path, "utf8")) as IntentryConfig;
  if (!raw.apiUrl || !raw.repositoryId || !raw.owner || !raw.name) {
    throw new Error(
      `Invalid ${CONFIG_DIR}/${CONFIG_FILE}: missing required fields.`,
    );
  }
  return {
    ...raw,
    defaultTargetLanguage: raw.defaultTargetLanguage ?? "typescript",
  };
}

export async function saveConfig(
  config: IntentryConfig,
  cwd = process.cwd(),
): Promise<string> {
  const dir = join(cwd, CONFIG_DIR);
  await mkdir(dir, { recursive: true });
  const path = configPath(cwd);
  await writeFile(path, `${JSON.stringify(config, null, 2)}\n`, "utf8");
  return path;
}
