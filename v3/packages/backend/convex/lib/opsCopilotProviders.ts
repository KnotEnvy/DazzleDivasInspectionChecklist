export const ANTHROPIC_MODELS = ["claude-sonnet-4-5", "claude-opus-4-5", "claude-haiku-4-5"] as const;
export const OPENAI_MODELS = ["gpt-4.1", "gpt-5", "o4-mini", "gpt-4.1-mini"] as const;
export type OpsProvider = "anthropic" | "openai";

const modelFallbacks: Record<OpsProvider, Readonly<Record<string, string>>> = {
  anthropic: {
    "claude-sonnet-4-5": "claude-sonnet-5-5",
    "claude-sonnet-4-5-20250929": "claude-sonnet-5-5",
    "claude-opus-4-5": "claude-opus-5-5",
    "claude-opus-4-5-20251101": "claude-opus-5-5",
    "claude-haiku-4-5": "claude-haiku-4-5-20251001",
  },
  openai: {
    "o4-mini": "gpt-5.6-terra",
    "o4-mini-2025-04-16": "gpt-5.6-terra",
    "gpt-5": "gpt-6.2-sol",
    "gpt-4.1": "gpt-6-luna",
    "gpt-4.1-mini": "gpt-6-luna",
  },
};

export function fallbackModel(provider: OpsProvider, model: string) {
  const fallbacks = modelFallbacks[provider];
  return Object.hasOwn(fallbacks, model) ? fallbacks[model] : undefined;
}

export function providerKey(provider: OpsProvider) {
  return (provider === "anthropic" ? process.env.ANTHROPIC_API_KEY : process.env.OPENAI_API_KEY)?.trim();
}

export function validModel(provider: OpsProvider, model: string) {
  return model.length <= 120 && /^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/.test(model)
    && (provider === "openai" || /^claude-[a-z0-9]/.test(model));
}

export function defaultModel(provider: OpsProvider) {
  const configured = (provider === "anthropic" ? process.env.ANTHROPIC_MODEL : process.env.OPENAI_MODEL)?.trim();
  return configured && validModel(provider, configured) ? configured : provider === "anthropic" ? ANTHROPIC_MODELS[0] : OPENAI_MODELS[0];
}

export function readProviderStatus() {
  return {
    anthropic: { configured: Boolean(providerKey("anthropic")), defaultModel: defaultModel("anthropic"), models: [...new Set([defaultModel("anthropic"), ...ANTHROPIC_MODELS])] },
    openai: { configured: Boolean(providerKey("openai")), defaultModel: defaultModel("openai"), models: [...new Set([defaultModel("openai"), ...OPENAI_MODELS])] },
  };
}
