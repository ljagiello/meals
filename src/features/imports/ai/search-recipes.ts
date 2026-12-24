// "Search the web". The model only starts the search; every link shown comes from the tool result, never from model text.
import { anthropic } from "@ai-sdk/anthropic";
import { generateText, isStepCount, type LanguageModel } from "ai";
import { cut } from "../../../domain/clean-text.ts";
import { siteOf } from "../new-import.ts";
import { fetchRecipePage, recipeJsonLd } from "./recipe-url.ts";

/** Video and social sites, and sites known to refuse us. */
const EXCLUDE = [
  "youtube.com",
  "pinterest.com",
  "facebook.com",
  "instagram.com",
  "tiktok.com",
  "reddit.com",
  "cooking.nytimes.com",
  "foodnetwork.com",
];
export type Hit = { title: string; url: string; site: string };

export function toHits(
  results: { title: string | null; url: string }[],
  limit = 8,
): Hit[] {
  const hits = new Map<string, Hit>();
  for (const result of results) {
    if (!URL.canParse(result.url)) continue;
    const url = new URL(result.url);
    if (
      url.protocol !== "https:" ||
      url.username !== "" ||
      url.pathname === "/"
    )
      continue;
    const key = url.hostname + url.pathname.replace(/\/$/, "");
    if (!hits.has(key))
      hits.set(key, {
        title: cut(result.title ?? siteOf(result.url), 120),
        url: `https://${url.hostname}${url.pathname}`,
        site: siteOf(result.url),
      });
  }
  return [...hits.values()].slice(0, limit);
}

/** Sends the typed words and nothing else. */
export async function searchRecipes(
  query: string,
  model: LanguageModel,
): Promise<Hit[]> {
  const { toolResults } = await generateText({
    model,
    instructions:
      "Call the web_search tool exactly once with the query you are given. Do not change its meaning. Then answer only: done",
    prompt: `Search the web for: ${query.slice(0, 200)} recipe`,
    tools: {
      // "direct": without it the model first writes code that filters the results.
      web_search: anthropic.tools.webSearch_20260318({
        maxUses: 1,
        allowedCallers: ["direct"],
        blockedDomains: EXCLUDE,
      }),
    },
    reasoning: "low",
    maxOutputTokens: 2_000,
    stopWhen: isStepCount(1),
    maxRetries: 1,
    timeout: { totalMs: 40_000 },
  });
  // The model cannot be forced to search, and a search that failed is no error to the SDK.
  if (toolResults.length === 0) throw new Error("No search was made");
  return toHits(
    toolResults.flatMap((result) =>
      result.dynamic === true ? [] : result.output,
    ),
  );
}

/** Opens the pages before showing them: dead and blocked links never reach the list, pages with recipe data come first. */
export async function openable(
  hits: Hit[],
  load: typeof fetchRecipePage = fetchRecipePage,
  limit = 5,
): Promise<Hit[]> {
  const pages = await Promise.all(
    hits.map(async (hit) => {
      const page = await load(hit.url);
      return page.ok
        ? { hit, hasRecipe: recipeJsonLd(page.html) !== null }
        : null;
    }),
  );
  const open = pages.filter((page) => page !== null);
  return [
    ...open.filter((page) => page.hasRecipe),
    ...open.filter((page) => !page.hasRecipe),
  ]
    .slice(0, limit)
    .map((page) => page.hit);
}
