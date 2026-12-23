// Everything outside our own database that an import may talk to. One place decides between the real services and the samples.
import "server-only";
import { gateway } from "ai";
import { supabaseUrl } from "../../lib/env.ts";
import type { Ai, TaskId } from "./ai/ai-task.ts";
import { toImportErrorCode } from "./ai/errors.ts";
import { MODELS } from "./ai/models.ts";
import { lookupBarcode } from "./ai/off-lookup.ts";
import { fetchRecipePage, type LoadedPage } from "./ai/recipe-url.ts";
import { type Hit, openable, searchRecipes } from "./ai/search-recipes.ts";
import type { ImportErrorCode } from "./messages.ts";
import { samplesAreOn } from "./sample-switch.ts";
import { SAMPLE_HITS, sampleModel, samplePage } from "./samples.ts";
import type { LookUp } from "./stock-items.ts";

export type Found =
  { ok: true; hits: Hit[] } | { ok: false; code: ImportErrorCode };
export type World = {
  /** null = no key is set up. */
  ai: (task: TaskId) => Ai | null;
  loadPage: (url: string) => Promise<LoadedPage>;
  searchWeb: (words: string) => Promise<Found>;
  lookUp: LookUp;
};

const samples: World = {
  ai: (task) => ({ first: sampleModel(task), second: null }),
  loadPage: samplePage,
  searchWeb: async () => ({ ok: true, hits: SAMPLE_HITS }),
  lookUp: async () => null,
};

/** Without this check the gateway client would look for a Vercel sign-in on the developer's machine. */
const hasKey = () =>
  Boolean(
    process.env.AI_GATEWAY_API_KEY ||
      process.env.VERCEL_OIDC_TOKEN ||
      process.env.VERCEL,
  );

const real: World = {
  ai: () =>
    hasKey()
      ? { first: gateway(MODELS.extract), second: gateway(MODELS.fallback) }
      : null,
  loadPage: fetchRecipePage,
  searchWeb: async (words) => {
    if (!hasKey()) return { ok: false, code: "config" };
    try {
      const hits = await searchRecipes(words, gateway(MODELS.search));
      return { ok: true, hits: await openable(hits) };
    } catch (error) {
      const code = toImportErrorCode(error);
      console.warn(`Web search: ${code}`);
      return { ok: false, code };
    }
  },
  lookUp: (barcode, seen) =>
    lookupBarcode(barcode, seen, {
      contact: process.env.OPEN_FOOD_FACTS_CONTACT,
    }),
};

export function theWorld(): World {
  const { MEALS_SAMPLE_AI, VERCEL } = process.env;
  return samplesAreOn({ MEALS_SAMPLE_AI, VERCEL }, supabaseUrl)
    ? samples
    : real;
}
