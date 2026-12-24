// A model for tests: answers with the given texts, one per call. Nothing leaves the machine.
import type { LanguageModel } from "ai";
import { MockLanguageModelV4 } from "ai/test";

const usage = {
  inputTokens: {
    total: 10,
    noCache: 10,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: 20, text: 20, reasoning: undefined },
};
type Finish = "stop" | "length" | "content-filter" | "error";

export const answers = (texts: string[], finish: Finish = "stop") => {
  let call = 0;
  return new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [
        {
          type: "text" as const,
          text: texts[Math.min(call++, texts.length - 1)] ?? "",
        },
      ],
      finishReason: { unified: finish, raw: undefined },
      usage,
      warnings: [],
    }),
  });
};
export const says = (...values: unknown[]) =>
  answers(values.map((value) => JSON.stringify(value)));
export const only = (ai: LanguageModel) => ({ ai });
