// Everything outside our own database that an import may talk to. One place decides between the real services and the samples.
import "server-only";
import { anthropic } from "@ai-sdk/anthropic";
import type { LanguageModel } from "ai";
import type { TaskId } from "./ai/ai-task.ts";
import { toImportErrorCode } from "./ai/errors.ts";
import { MODEL } from "./ai/models.ts";
import { lookupBarcode } from "./ai/off-lookup.ts";
import { fetchRecipePage, type LoadedPage } from "./ai/recipe-url.ts";
import { type Hit, openable, searchRecipes } from "./ai/search-recipes.ts";
import type { ImportErrorCode } from "./messages.ts";
import {
  isSampleAddress,
  SAMPLE_HITS,
  sampleModel,
  samplePage,
} from "./samples.ts";
import { samplesOn } from "./samples-on.ts";
import type { LookUp } from "./stock-items.ts";

export type Found =
  { ok: true; hits: Hit[] } | { ok: false; code: ImportErrorCode };
export type World = {
  /** null = no key is set up. */
  ai: (task: TaskId) => LanguageModel | null;
  loadPage: (url: string) => Promise<LoadedPage>;
  searchWeb: (words: string) => Promise<Found>;
  lookUp: LookUp;
};

const samples: World = {
  ai: sampleModel,
  loadPage: samplePage,
  searchWeb: async () => ({ ok: true, hits: SAMPLE_HITS }),
  lookUp: async () => null,
};

const hasKey = () => Boolean(process.env.ANTHROPIC_API_KEY);

const real: World = {
  ai: () => (hasKey() ? anthropic(MODEL) : null),
  loadPage: fetchRecipePage,
  searchWeb: async (words) => {
    if (!hasKey()) return { ok: false, code: "config" };
    try {
      const hits = await searchRecipes(words, anthropic(MODEL));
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

/** Samples for everything that needs AI, but the page itself is read for real, and code alone sorts its lines. */
const realPage: World = {
  ...samples,
  ai: () => null,
  loadPage: fetchRecipePage,
};

/** `link` = the page this import reads. */
export function theWorld(link: string | null = null): World {
  if (!samplesOn()) return real;
  return link && !isSampleAddress(link) ? realPage : samples;
}
