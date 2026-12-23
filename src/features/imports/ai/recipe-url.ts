// The page behind a recipe link. Plain code: no model takes part in choosing or fetching an address.
import { guardedFetchText, isGuardedFetchError } from "guarded-fetch";

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
const isObject = (v: Json | undefined): v is { [k: string]: Json } =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isRecipe = (o: { [k: string]: Json }) =>
  o["@type"] === "Recipe" ||
  (Array.isArray(o["@type"]) && o["@type"].includes("Recipe"));

function findRecipe(node: Json): { [k: string]: Json } | null {
  const queue: Json[] = [node];
  for (let i = 0; i < queue.length && i < 5_000; i++) {
    const next = queue[i];
    if (Array.isArray(next)) queue.push(...next);
    else if (isObject(next)) {
      if (isRecipe(next)) return next;
      queue.push(...Object.values(next));
    }
  }
  return null;
}

const KEEP = [
  "name",
  "recipeYield",
  "totalTime",
  "recipeIngredient",
  "recipeInstructions",
  "nutrition",
];
/** Longer than any real recipe. */
const MAX_JSON = 60_000;

/**
 * The text of every <script type="application/ld+json">. Walks forward once: a page is hostile until proven otherwise,
 * and a single clever regular expression over three megabytes can keep the server busy for minutes.
 */
function* dataScripts(html: string): Generator<string> {
  const open = /<script\b/gi;
  const close = /<\/script/gi;
  while (open.exec(html)) {
    const start = html.indexOf(">", open.lastIndex);
    if (start < 0) return;
    const tag = html.slice(
      open.lastIndex,
      Math.min(start, open.lastIndex + 500),
    );
    close.lastIndex = start;
    const end = close.exec(html)?.index;
    if (end === undefined) return;
    if (/type\s*=\s*["']?application\/ld\+json/i.test(tag))
      yield html.slice(start + 1, end);
    open.lastIndex = end;
  }
}

/** The schema.org Recipe of a page, only the fields the app uses. null when the page has none. */
export function recipeJsonLd(html: string): Record<string, unknown> | null {
  for (const text of dataScripts(html)) {
    try {
      const recipe = findRecipe(JSON.parse(text) as Json);
      if (recipe === null) continue;
      const kept = Object.fromEntries(
        KEEP.filter((key) => key in recipe).map((key) => [key, recipe[key]]),
      );
      if (JSON.stringify(kept).length <= MAX_JSON) return kept;
    } catch {
      // Broken JSON-LD is common; try the next block.
    }
  }
  return null;
}

export type LoadedPage =
  { ok: true; html: string } | { ok: false; code: "blocked" | "timeout" };

/** Only public https addresses, checked again at every redirect and when connecting. */
export async function fetchRecipePage(url: string): Promise<LoadedPage> {
  try {
    const html = await guardedFetchText(url, {
      httpsOnly: true,
      timeoutMs: 8_000,
      maxRedirects: 3,
      maxResponseBytes: 3 * 1024 * 1024,
      throwOnHttpError: true,
    });
    return { ok: true, html };
  } catch (error) {
    const slow = isGuardedFetchError(error) && error.code === "timeout";
    return { ok: false, code: slow ? "timeout" : "blocked" };
  }
}
