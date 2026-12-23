// Open Food Facts, one product by barcode. ODbL: show "Data from Open Food Facts" with a link next to the values.
import { z } from "zod";
import { lookupCodes } from "./barcodes.ts";
import { checkColumn } from "./checks.ts";

const Reply = z.object({
  product: z
    .object({
      code: z.string(),
      product_name: z.string().optional(),
      brands: z.string().optional(),
      nutriments: z
        .record(z.string(), z.union([z.string(), z.number()]))
        .optional(),
    })
    .optional(),
});
export type DbFood = {
  code: string;
  name: string;
  brand: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number | null;
};

const COMMON = new Set([
  "organic",
  "organics",
  "fresh",
  "natural",
  "original",
  "plain",
  "classic",
  "low",
  "fat",
  "free",
  "reduced",
  "whole",
  "food",
  "foods",
  "market",
  "with",
  "and",
  "the",
  "everyday",
  "value",
]);
const words = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .normalize("NFD")
      .replace(/\p{M}|['\u2019]/gu, "")
      .replace(/[^a-z0-9 ]+/g, " ")
      .split(" ")
      .filter((w) => w.length > 2)
      .map((w) => w.replace(/s$/, "")),
  );
const meet = (a: Set<string>, b: Set<string>) => [...a].some((w) => b.has(w));
const useful = (s: string) =>
  new Set([...words(s)].filter((w) => !COMMON.has(w) && !COMMON.has(`${w}s`)));

/** sure = brand and a telling name word both agree. maybe = the name agrees, the brand is unknown on one side. A misread digit can hit another product. */
export function sameProduct(
  seen: { name: string; brand: string | null },
  found: { name: string; brand: string },
): "sure" | "maybe" | "no" {
  const brands = new Set([...words(seen.brand ?? ""), ...words(found.brand)]);
  const telling = (s: string) =>
    new Set([...useful(s)].filter((w) => !brands.has(w))); // brand words inside a name prove nothing about the food
  if (!meet(telling(seen.name), telling(found.name))) return "no";
  if (
    seen.brand !== null &&
    meet(words(seen.brand), words(`${found.brand} ${found.name}`))
  )
    return "sure";
  return seen.brand === null || found.brand.trim() === "" ? "maybe" : "no";
}

export async function lookupBarcode(
  printed: string,
  seen: { name: string; brand: string | null },
  opts: {
    /** OPEN_FOOD_FACTS_CONTACT. Not set = no look-up. */ contact:
      | string
      | undefined;
    fetch?: typeof fetch;
  },
): Promise<DbFood | null> {
  if (opts.contact === undefined || opts.contact === "") return null;
  for (const [i, code] of lookupCodes(printed).entries()) {
    try {
      const url = `https://world.openfoodfacts.org/api/v2/product/${code}?fields=code,product_name,brands,nutriments`;
      const res = await (opts.fetch ?? fetch)(url, {
        headers: { "User-Agent": `HomeKitchen/1.0 (${opts.contact})` },
        signal: AbortSignal.timeout(3_000),
      });
      if (!res.ok) continue;
      const p = Reply.parse(await res.json()).product;
      const n = (k: string) => {
        const v = p?.nutriments?.[`${k}_100g`];
        return typeof v === "number" ? v : null;
      };
      const kcal = n("energy-kcal"),
        protein = n("proteins"),
        carbs = n("carbohydrates"),
        fat = n("fat"),
        fiber = n("fiber");
      if (
        p === undefined ||
        kcal === null ||
        protein === null ||
        carbs === null ||
        fat === null
      )
        continue;
      const food: DbFood = {
        code: p.code,
        name: p.product_name ?? "",
        brand: p.brands ?? "",
        kcal,
        protein,
        carbs,
        fat,
        fiber,
      };
      const bad = checkColumn({
        format: "us",
        per: { amount: 100, unit: "g" },
        kcal,
        kj: null,
        protein,
        carbs,
        fat,
        satFat: null,
        sugars: null,
        fiber,
        sodiumMg: null,
        saltG: null,
      });
      const same = sameProduct(seen, food);
      // The second reading of an 8-digit code (UPC-E) must be beyond doubt.
      if (
        bad.length === 0 &&
        (same === "sure" || (same === "maybe" && i === 0))
      )
        return food;
    } catch {
      /* slow or down: the item simply asks for a label photo */
    }
  }
  return null;
}
