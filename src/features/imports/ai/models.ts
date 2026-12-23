// The only place with model ids and the retention switch. Dependabot does not see these: scripts/check-pins.mjs does.
export const MODELS = {
  extract: "anthropic/claude-sonnet-5.6",
  fallback: "openai/gpt-6.2-sol",
  /** Only starts the web search. Must accept toolChoice 'required', which Claude 5.6 rejects. */
  search: "openai/gpt-6-luna",
} as const;
/** Owner's decision. false allows providers to keep requests for up to 30 days. */
export const ZERO_RETENTION = true;
export const PRIVACY = {
  zeroDataRetention: ZERO_RETENTION,
  disallowPromptTraining: true,
};
