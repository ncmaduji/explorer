// Standard gpt-6.1-terra rates from https://developers.openai.com/api/docs/pricing
// and https://developers.openai.com/api/docs/models/gpt-6.1-terra (checked 2026-12-14).
// Cached input and cache writes are subsets of input tokens and replace the input rate.
// A request above 272,000 input tokens uses 2× input and cache rates and 1.5× output
// for that whole request. Regional, batch, flex, and fast-mode premiums are not applied.
// Cache writes without a 12-hour split use the 30-minute write rate.

export const terraStandardPricing = {
  model: "gpt-6.1-terra",
  tier: "standard",
  inputPerMillionUsd: 1,
  cachedInputPerMillionUsd: 0.05,
  cacheWrite30mPerMillionUsd: 1.25,
  cacheWrite12hPerMillionUsd: 2.5,
  outputPerMillionUsd: 5,
  longContextInputTokens: 272_000,
  longContextInputMultiplier: 2,
  longContextOutputMultiplier: 1.5,
} as const;

export type TokenUsage = {
  inputTokens: number;
  cachedInputTokens: number;
  cacheWriteTokens: number;
  cacheWrite12hTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  totalTokens: number;
};

export type ApiUsage = {
  input_tokens?: number;
  output_tokens?: number;
  total_tokens?: number;
  input_tokens_details?: {
    cached_tokens?: number;
    cache_write_tokens?: number;
    cache_write_tokens_details?: {
      ttl_12h_tokens?: number;
      ttl_30m_tokens?: number;
    };
  } | null;
  output_tokens_details?: {
    reasoning_tokens?: number;
  } | null;
};

export function usageFromApi(usage: ApiUsage | null | undefined): TokenUsage | undefined {
  if (!usage || typeof usage.input_tokens !== "number" || typeof usage.output_tokens !== "number") {
    return undefined;
  }

  const cacheWriteTokens = numberOrZero(usage.input_tokens_details?.cache_write_tokens);
  const reported12h = numberOrZero(usage.input_tokens_details?.cache_write_tokens_details?.ttl_12h_tokens);

  return {
    inputTokens: usage.input_tokens,
    cachedInputTokens: numberOrZero(usage.input_tokens_details?.cached_tokens),
    cacheWriteTokens,
    cacheWrite12hTokens: Math.min(reported12h, cacheWriteTokens),
    outputTokens: usage.output_tokens,
    reasoningTokens: numberOrZero(usage.output_tokens_details?.reasoning_tokens),
    totalTokens:
      typeof usage.total_tokens === "number"
        ? usage.total_tokens
        : usage.input_tokens + usage.output_tokens,
  };
}

export function estimateUsageCost(usage: TokenUsage): number {
  const long = usage.inputTokens > terraStandardPricing.longContextInputTokens;
  const inputMultiplier = long ? terraStandardPricing.longContextInputMultiplier : 1;
  const outputMultiplier = long ? terraStandardPricing.longContextOutputMultiplier : 1;
  const write12h = Math.min(usage.cacheWrite12hTokens, usage.cacheWriteTokens);
  const write30m = Math.max(0, usage.cacheWriteTokens - write12h);
  const fresh = Math.max(0, usage.inputTokens - usage.cachedInputTokens - usage.cacheWriteTokens);
  const inputUsd =
    fresh * terraStandardPricing.inputPerMillionUsd +
    usage.cachedInputTokens * terraStandardPricing.cachedInputPerMillionUsd +
    write30m * terraStandardPricing.cacheWrite30mPerMillionUsd +
    write12h * terraStandardPricing.cacheWrite12hPerMillionUsd;
  const outputUsd = usage.outputTokens * terraStandardPricing.outputPerMillionUsd;
  return (inputUsd * inputMultiplier + outputUsd * outputMultiplier) / 1_000_000;
}

export function roundUsd(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function numberOrZero(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}
