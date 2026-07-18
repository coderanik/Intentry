import {
  DEFAULT_MODELS,
  DEFAULT_VERIFIER_MODEL_MAP,
  ModelConfigError,
  PROVIDER_IDS,
  isProviderId,
  type ModelConfig,
  type ModelRef,
  type ProviderId,
} from "./types.js";

function requireProvider(raw: string | undefined, label: string): ProviderId {
  const value = (raw ?? "").trim().toLowerCase();
  if (!value) {
    throw new ModelConfigError(`${label} is required.`);
  }
  if (!isProviderId(value)) {
    throw new ModelConfigError(
      `${label} "${raw}" is unsupported. Use: anthropic, openai, openai-compatible.`,
    );
  }
  return value;
}

function resolveApiKey(
  provider: ProviderId,
  env: NodeJS.ProcessEnv,
): string | undefined {
  switch (provider) {
    case "anthropic":
      return env.ANTHROPIC_API_KEY;
    case "openai":
      return env.OPENAI_API_KEY;
    case "openai-compatible":
      return env.OPENAI_COMPATIBLE_API_KEY ?? env.OPENAI_API_KEY;
  }
}

function resolveBaseUrl(
  provider: ProviderId,
  env: NodeJS.ProcessEnv,
  required: boolean,
): string | undefined {
  if (provider !== "openai-compatible") {
    return undefined;
  }
  const baseUrl = env.OPENAI_COMPATIBLE_BASE_URL?.trim();
  if (!baseUrl) {
    if (required) {
      throw new ModelConfigError(
        "OPENAI_COMPATIBLE_BASE_URL is required when using the openai-compatible provider.",
      );
    }
    return undefined;
  }
  return baseUrl.replace(/\/$/, "");
}

function verifierModelEnv(
  provider: ProviderId,
  env: NodeJS.ProcessEnv,
): string | undefined {
  switch (provider) {
    case "anthropic":
      return env.VERIFIER_MODEL_ANTHROPIC;
    case "openai":
      return env.VERIFIER_MODEL_OPENAI;
    case "openai-compatible":
      return env.VERIFIER_MODEL_OPENAI_COMPATIBLE;
  }
}

function modelRef(
  provider: ProviderId,
  model: string | undefined,
  env: NodeJS.ProcessEnv,
  options: { requireCompatibleBaseUrl?: boolean } = {},
): ModelRef {
  const requireCompatibleBaseUrl = options.requireCompatibleBaseUrl ?? true;
  return {
    provider,
    model: (model?.trim() || DEFAULT_MODELS[provider]).trim(),
    apiKey: resolveApiKey(provider, env),
    baseUrl: resolveBaseUrl(provider, env, requireCompatibleBaseUrl),
  };
}

/**
 * Parses maps like:
 *   "anthropic=openai,openai=anthropic,openai-compatible=anthropic"
 * or with explicit verifier models:
 *   "anthropic=openai:gpt-4o,openai=anthropic:claude-sonnet-4-5"
 */
export function parseVerifierModelMap(
  raw: string | undefined,
): Partial<Record<ProviderId, { provider: ProviderId; model?: string }>> {
  const result: Partial<
    Record<ProviderId, { provider: ProviderId; model?: string }>
  > = {};
  if (!raw?.trim()) {
    return result;
  }

  for (const pair of raw.split(",")) {
    const trimmed = pair.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) {
      throw new ModelConfigError(
        `Invalid VERIFIER_MODEL_MAP entry "${trimmed}". Expected from=to or from=to:model.`,
      );
    }
    const from = trimmed.slice(0, eq).trim().toLowerCase();
    const toRaw = trimmed.slice(eq + 1).trim();
    const [toProviderRaw, ...modelParts] = toRaw.split(":");
    const toProvider = (toProviderRaw ?? "").trim().toLowerCase();
    const model = modelParts.join(":").trim() || undefined;

    if (!isProviderId(from) || !isProviderId(toProvider)) {
      throw new ModelConfigError(
        `Invalid VERIFIER_MODEL_MAP entry "${trimmed}". Providers must be anthropic, openai, or openai-compatible.`,
      );
    }
    result[from] = { provider: toProvider, model };
  }

  return result;
}

/**
 * Ensures no authoring provider verifies with itself. Throws ModelConfigError
 * listing every illegal identity mapping.
 */
export function assertVerifierMapHasNoSelfMaps(
  map: Record<ProviderId, ModelRef>,
): void {
  const violations: string[] = [];
  for (const [from, target] of Object.entries(map) as Array<
    [ProviderId, ModelRef]
  >) {
    if (target.provider === from) {
      violations.push(`${from}→${target.provider}`);
    }
  }
  if (violations.length > 0) {
    throw new ModelConfigError(
      `verifierModelMap must not map a provider to itself (got ${violations.join(", ")}). ` +
        `Extraction and verification stay on different providers so one model's blind spots cannot rubber-stamp its own claims.`,
    );
  }
}

function buildVerifierRouting(
  env: NodeJS.ProcessEnv,
  fallbackProvider: ProviderId,
): {
  verifierModelMap: Record<ProviderId, ModelRef>;
  verifierEndpoints: Record<ProviderId, ModelRef>;
} {
  const raw = env.VERIFIER_MODEL_MAP ?? env.VERIFIER_PROVIDER_MAP;
  const parsed = parseVerifierModelMap(raw);

  const targetByAuthoring = {} as Record<ProviderId, ProviderId>;
  const modelOverrideByAuthoring = {} as Partial<
    Record<ProviderId, string | undefined>
  >;

  for (const from of PROVIDER_IDS) {
    const override = parsed[from];
    targetByAuthoring[from] =
      override?.provider ?? DEFAULT_VERIFIER_MODEL_MAP[from];
    modelOverrideByAuthoring[from] = override?.model;
  }

  const neededProviders = new Set<ProviderId>([
    ...Object.values(targetByAuthoring),
    fallbackProvider,
  ]);

  const verifierEndpoints = {} as Record<ProviderId, ModelRef>;
  for (const provider of PROVIDER_IDS) {
    const usedAsTarget = neededProviders.has(provider);
    // Prefer an explicit override from any authoring entry that points here.
    const overrideModel = (
      Object.entries(targetByAuthoring) as Array<[ProviderId, ProviderId]>
    ).find(([, to]) => to === provider)?.[0];
    const fromAuthoring =
      overrideModel !== undefined
        ? modelOverrideByAuthoring[overrideModel]
        : undefined;

    verifierEndpoints[provider] = modelRef(
      provider,
      fromAuthoring ?? verifierModelEnv(provider, env),
      env,
      { requireCompatibleBaseUrl: usedAsTarget },
    );
  }

  // Apply per-authoring model overrides onto the shared endpoint template.
  const verifierModelMap = {} as Record<ProviderId, ModelRef>;
  for (const from of PROVIDER_IDS) {
    const to = targetByAuthoring[from];
    const overrideModel = modelOverrideByAuthoring[from];
    verifierModelMap[from] = overrideModel
      ? { ...verifierEndpoints[to], model: overrideModel }
      : verifierEndpoints[to];
  }

  assertVerifierMapHasNoSelfMaps(verifierModelMap);
  return { verifierModelMap, verifierEndpoints };
}

/**
 * Loads and validates the provider-agnostic model config from the environment.
 * Call once at process startup (API worker, CLI, GitHub App) so illegal
 * verifier self-maps fail fast.
 */
export function loadModelConfig(
  env: NodeJS.ProcessEnv = process.env,
): ModelConfig {
  const extractionProvider = requireProvider(
    env.EXTRACTION_PROVIDER ?? env.LLM_PROVIDER ?? "anthropic",
    "EXTRACTION_PROVIDER",
  );
  const extractionModel = modelRef(
    extractionProvider,
    env.EXTRACTION_MODEL ?? env.LLM_MODEL,
    env,
  );

  const falsifiabilityProvider = requireProvider(
    env.FALSIFIABILITY_PROVIDER ??
      env.EXTRACTION_PROVIDER ??
      env.LLM_PROVIDER ??
      "anthropic",
    "FALSIFIABILITY_PROVIDER",
  );
  const falsifiabilityCheckModel = modelRef(
    falsifiabilityProvider,
    env.FALSIFIABILITY_MODEL ?? env.EXTRACTION_MODEL ?? env.LLM_MODEL,
    env,
  );

  const verifierFallbackProvider = requireProvider(
    env.VERIFIER_FALLBACK_PROVIDER ?? "anthropic",
    "VERIFIER_FALLBACK_PROVIDER",
  );

  const { verifierModelMap, verifierEndpoints } = buildVerifierRouting(
    env,
    verifierFallbackProvider,
  );

  return {
    extractionModel,
    falsifiabilityCheckModel,
    verifierModelMap,
    verifierFallbackProvider,
    verifierEndpoints,
  };
}

let cached: ModelConfig | undefined;

/** Cached singleton; use `loadModelConfig` with a fresh env in tests. */
export function getModelConfig(
  env: NodeJS.ProcessEnv = process.env,
): ModelConfig {
  cached ??= loadModelConfig(env);
  return cached;
}

/** Test helper to drop the singleton between cases. */
export function resetModelConfigCache(): void {
  cached = undefined;
}
