// The part of a recipe page that code copies word for word: title, servings, minutes, steps, ingredient lines, the site's own nutrition.
import { z } from "zod";
import { cleanText, cut } from "../../../domain/clean-text.ts";
import type { Nutrient, PrintedNutrient } from "../../../domain/drafts.ts";
import { parsePrintedNumber } from "./checks.ts";

const Text = z.union([z.string(), z.number()]).transform(String);
const Page = z.object({
  name: Text.optional(),
  recipeYield: z.union([Text, z.array(Text)]).nullish(),
  totalTime: z.string().nullish().catch(null),
  recipeIngredient: z.array(Text).optional(),
  recipeInstructions: z.unknown().optional(),
  nutrition: z.record(z.string(), z.unknown()).nullish().catch(null),
});
export type PageRecipe = {
  title: string;
  servings: number | null;
  totalMinutes: number | null;
  lines: string[];
  steps: string[];
  statedPerServing: PrintedNutrient[];
};

const ENTITY: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  frac12: "½",
  frac14: "¼",
  frac34: "¾",
  deg: "°",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  ndash: "–",
  mdash: "—",
};
const decode = (s: string) =>
  s.replace(
    /&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi,
    (all: string, dec?: string, hex?: string, name?: string) => {
      const code =
        dec !== undefined
          ? Number(dec)
          : hex !== undefined
            ? Number.parseInt(hex, 16)
            : null;
      if (code === null) return ENTITY[(name ?? "").toLowerCase()] ?? all;
      return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff)
        ? String.fromCodePoint(code)
        : " ";
    },
  );
const plain = (s: string) =>
  cleanText(decode(s.replace(/<[^<>]+>/g, " ")))
    .replace(/\s+/g, " ")
    .trim();

/** Strings, HowToStep, and HowToSection with nested steps. */
function stepsOf(node: unknown): string[] {
  if (typeof node === "string")
    return node
      .replace(/<\/(?:p|li|div)>|<br\s*\/?>/gi, "\n")
      .split(/\n+/)
      .map(plain)
      .filter(Boolean);
  if (Array.isArray(node)) return node.flatMap(stepsOf);
  if (typeof node !== "object" || node === null) return [];
  if ("itemListElement" in node) return stepsOf(node.itemListElement);
  if ("text" in node && typeof node.text === "string")
    return [plain(node.text)].filter(Boolean);
  return "name" in node && typeof node.name === "string"
    ? [plain(node.name)].filter(Boolean)
    : [];
}

/** ISO 8601: PT1H30M, P0DT45M. */
function minutesOf(time: string | null | undefined): number | null {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:[\d.]+S)?)?$/.exec(
    time ?? "",
  );
  const total =
    m === null
      ? 0
      : Number(m[1] ?? 0) * 1440 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
  return total > 0 && total <= 2880 ? total : null;
}

const STATED: [string, Nutrient, PrintedNutrient["unit"]][] = [
  ["calories", "energy", "kcal"],
  ["proteinContent", "protein", "g"],
  ["carbohydrateContent", "carbs", "g"],
  ["fatContent", "fat", "g"],
  ["saturatedFatContent", "saturated_fat", "g"],
  ["sugarContent", "sugars", "g"],
  ["fiberContent", "fiber", "g"],
  ["sodiumContent", "sodium", "mg"],
];
/** What the site says about one serving. Kept beside the app's own numbers, never used in a calculation. */
function statedOf(
  nutrition: Record<string, unknown> | null | undefined,
): PrintedNutrient[] {
  return STATED.flatMap(([key, nutrient, usual]) => {
    const value = nutrition?.[key];
    if (typeof value !== "string" && typeof value !== "number") return [];
    const printed = cut(plain(String(value)), 40);
    const amount = parsePrintedNumber(printed);
    if (amount === null) return [];
    const unit =
      nutrient === "energy"
        ? /kj/i.test(printed)
          ? "kJ"
          : "kcal"
        : (/\d\s*(mg|g)\b/i.exec(printed)?.[1]?.toLowerCase() ?? usual);
    return [
      {
        nutrient,
        amount,
        unit: unit as PrintedNutrient["unit"],
        printed,
        qualifier: /^\s*(<|less than)/i.test(printed) ? "less_than" : "exact",
      },
    ];
  });
}

export function pageRecipe(recipe: Record<string, unknown>): PageRecipe | null {
  const page = Page.safeParse(recipe);
  if (!page.success) return null;
  const lines = (page.data.recipeIngredient ?? []).map(plain).filter(Boolean);
  if (lines.length === 0) return null;
  const yields = [page.data.recipeYield ?? []].flat();
  const servings = Number(/\d+(?:\.\d+)?/.exec(yields[0] ?? "")?.[0] ?? 0);
  return {
    title: plain(page.data.name ?? ""),
    servings: servings > 0 && servings <= 50 ? servings : null,
    totalMinutes: minutesOf(page.data.totalTime),
    lines: lines.slice(0, 60).map((line) => cut(line, 300)),
    steps: stepsOf(page.data.recipeInstructions).slice(0, 40),
    statedPerServing: statedOf(page.data.nutrition),
  };
}

const SKIP = new Set([
  "script",
  "style",
  "noscript",
  "template",
  "svg",
  "nav",
  "footer",
  "header",
  "form",
  "iframe",
]);
const BREAK = /^(?:p|li|div|h[1-6]|tr|section|article|br)$/;

/** The readable text of a page without recipe data, for the reading step. One walk forward, also on a broken or hostile page. */
export function pageText(html: string, limit = 20_000): string {
  const tag = /<(?:!--|(\/?)([a-z][a-z0-9]*))/gi;
  const neverClosed = new Set<string>();
  let out = "";
  let from = 0;
  for (
    let m = tag.exec(html);
    m && out.length < limit * 4;
    m = tag.exec(html)
  ) {
    out += html.slice(from, m.index);
    const name = m[2]?.toLowerCase();
    let end = html.indexOf(name ? ">" : "-->", tag.lastIndex);
    if (end < 0) {
      from = html.length;
      break;
    }
    end += name ? 1 : 3;
    if (name && !m[1] && SKIP.has(name) && !neverClosed.has(name)) {
      const close = new RegExp(`</${name}\\b[^<>]*>`, "gi");
      close.lastIndex = end;
      if (close.exec(html)) end = close.lastIndex;
      else neverClosed.add(name);
    }
    out += name && BREAK.test(name) ? "\n" : " ";
    from = end;
    tag.lastIndex = end;
  }
  out += html.slice(from);
  return cut(
    decode(out.slice(0, limit * 4))
      .replace(/[^\S\n]+/g, " ")
      .replace(/ ?\n[ \n]*/g, "\n")
      .trim(),
    limit,
  );
}
