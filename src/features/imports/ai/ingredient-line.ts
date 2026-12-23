// Code-only fallback for ingredient lines from structured data. Used when the AI call is not available.
import type { Unit } from "../../../domain/drafts.ts";

const UNIT_WORDS: Record<string, Unit> = {
  g: "g",
  gram: "g",
  grams: "g",
  kg: "kg",
  oz: "oz",
  ounce: "oz",
  ounces: "oz",
  lb: "lb",
  lbs: "lb",
  pound: "lb",
  pounds: "lb",
  ml: "ml",
  l: "l",
  litre: "l",
  liter: "l",
  tsp: "tsp",
  teaspoon: "tsp",
  teaspoons: "tsp",
  tbsp: "tbsp",
  tablespoon: "tbsp",
  tablespoons: "tbsp",
  cup: "cup",
  cups: "cup",
  clove: "clove",
  cloves: "clove",
  can: "can",
  cans: "can",
  tin: "can",
  slice: "slice",
  slices: "slice",
  bunch: "bunch",
  handful: "handful",
  pinch: "pinch",
  package: "pack",
  pack: "pack",
  packet: "pack",
  szklanka: "glass",
  szklanki: "glass",
};
const FRACTIONS: Record<string, number> = {
  "½": 0.5,
  "⅓": 1 / 3,
  "⅔": 2 / 3,
  "¼": 0.25,
  "¾": 0.75,
  "⅛": 0.125,
  "⅜": 0.375,
  "⅝": 0.625,
  "⅞": 0.875,
};

function amount(text: string): { value: number; rest: string } | null {
  const m =
    /^\s*(\d+(?:[.,]\d+)?)?\s*(?:(\d+)\s*[/⁄]\s*(\d+)|([½⅓⅔¼¾⅛⅜⅝⅞]))?/.exec(
      text,
    );
  if (m === null || m[0].trim() === "") return null;
  // "1/2" is caught by the first group as "1", so handle a plain fraction first.
  const plain = /^\s*(\d+)\s*[/⁄]\s*(\d+)/.exec(text);
  if (plain !== null)
    return {
      value: Number(plain[1]) / Number(plain[2]),
      rest: text.slice(plain[0].length),
    };
  const value =
    Number((m[1] ?? "0").replace(",", ".")) +
    (m[2] && m[3] ? Number(m[2]) / Number(m[3]) : 0) +
    (m[4] ? (FRACTIONS[m[4]] ?? 0) : 0);
  return value > 0 ? { value, rest: text.slice(m[0].length) } : null;
}

export type ParsedLine = { quantity: number | null; unit: Unit; name: string };
/** null = the line needs a person or the AI step. */
export function parseIngredientLine(line: string): ParsedLine | null {
  let clean = line.replace(/\$\d+(?:\.\d+)?\*?/g, "");
  while (/\([^()]*\)/.test(clean)) clean = clean.replace(/\([^()]*\)/g, " "); // brackets inside brackets
  clean = clean.replace(/\s+/g, " ").trim();
  const first = amount(clean);
  if (first === null)
    return /\b(to taste|for serving|optional|pinch)\b|^(salt|pepper|kosher salt|freshly ground|fresh |sea salt|cooking spray)/i.test(
      clean,
    )
      ? { quantity: null, unit: "to_taste", name: clean.replace(/,.*$/, "") }
      : null;
  if (/^\s*-\s*[a-z]/i.test(first.rest)) return null; // "14-ounce can": the number is a pack size, not a count
  const rest = first.rest
    .replace(/^\s*(?:-|–|to|or)\s*[\d½⅓⅔¼¾⅛.,/⁄ ]+/, " ")
    .trim(); // range: keep the lower number
  const word = /^([a-ząćęłńóśźż]+)\.?(?=\s|$)/i.exec(rest);
  const unit =
    word === null ? undefined : UNIT_WORDS[(word[1] ?? "").toLowerCase()];
  const name = (
    unit === undefined || word === null ? rest : rest.slice(word[0].length)
  )
    .replace(/^\s*of\s+/i, "")
    .replace(/,.*$/, "")
    .trim();
  return name.length < 2 || /\d/.test(name)
    ? null
    : {
        quantity: Math.round(first.value * 1000) / 1000,
        unit: unit ?? "piece",
        name,
      };
}
