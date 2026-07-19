import { apiRequest } from "../api.js";
import { saveConfig, type IntentryConfig } from "../config.js";
import { resolveRepoIdentity } from "../git.js";

export interface InitOptions {
  apiUrl?: string;
  language?: string;
  owner?: string;
  name?: string;
}

export async function runInit(options: InitOptions): Promise<void> {
  const cwd = process.cwd();
  const identity = await resolveRepoIdentity(cwd);
  const owner = options.owner?.trim() || identity.owner;
  const name = options.name?.trim() || identity.name;
  const apiUrl = (
    options.apiUrl ??
    process.env.INTENTRY_API_URL ??
    "http://localhost:3001"
  ).replace(/\/$/, "");
  const language = (options.language ?? "typescript").toLowerCase();
  if (language !== "typescript" && language !== "python") {
    throw new Error(
      `Unsupported language "${language}". Use typescript or python.`,
    );
  }

  const result = await apiRequest<{
    repository: {
      id: string;
      owner: string;
      name: string;
      defaultBranch: string;
    };
    defaultTargetLanguage: "typescript" | "python";
  }>(apiUrl, "POST", "/cli/repos", {
    owner,
    name,
    defaultBranch: identity.defaultBranch,
    defaultTargetLanguage: language,
  });

  const config: IntentryConfig = {
    apiUrl,
    repositoryId: result.repository.id,
    owner: result.repository.owner,
    name: result.repository.name,
    defaultTargetLanguage: result.defaultTargetLanguage,
  };
  const path = await saveConfig(config, cwd);

  console.log(`Registered ${config.owner}/${config.name}`);
  console.log(`  repository id: ${config.repositoryId}`);
  console.log(`  api:            ${config.apiUrl}`);
  console.log(`  language:       ${config.defaultTargetLanguage}`);
  console.log(`  config:         ${path}`);
}
