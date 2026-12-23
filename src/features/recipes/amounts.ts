// Amounts as a cook reads them, and what happens to them when a planned meal cooks more or less than the recipe. Pure.
import type { Unit } from "@/domain/drafts";
import type { RecipeForm } from "./recipe-form";

/** One ingredient of one part. `factor` = how much of the recipe's own amount is cooked. */
export type AmountLine = {
  name: string;
  part: string;
  quantity: number | null;
  unit: Unit;
  grams: number | null;
  factor: number;
};

const LABEL: Record<Unit, [one: string, many: string]> = {
  g: ["g", "g"],
  kg: ["kg", "kg"],
  oz: ["oz", "oz"],
  lb: ["lb", "lb"],
  ml: ["ml", "ml"],
  l: ["l", "l"],
  tsp: ["tsp", "tsp"],
  tbsp: ["tbsp", "tbsp"],
  fl_oz: ["fl oz", "fl oz"],
  cup: ["cup", "cups"],
  glass: ["glass", "glasses"],
  piece: ["", ""],
  slice: ["slice", "slices"],
  clove: ["clove", "cloves"],
  can: ["can", "cans"],
  pack: ["pack", "packs"],
  scoop: ["scoop", "scoops"],
  bunch: ["bunch", "bunches"],
  handful: ["handful", "handfuls"],
  pinch: ["pinch", "pinches"],
  to_taste: ["", ""],
};
export const unitLabel = (unit: Unit, quantity = 1): string =>
  LABEL[unit][quantity > 1 ? 1 : 0];

/** The smallest difference that makes sense in a kitchen. */
function stepOf(quantity: number, unit: Unit): number {
  switch (unit) {
    case "g":
    case "ml":
      return quantity >= 100 ? 10 : quantity >= 20 ? 5 : 1;
    case "kg":
    case "l":
      return 0.05;
    case "lb":
      return 0.1;
    case "oz":
    case "fl_oz":
      return quantity >= 4 ? 1 : 0.5;
    case "cup":
    case "glass":
      return 0.25;
    case "tsp":
    case "tbsp":
      return quantity >= 1 ? 0.5 : 0.25;
    case "slice":
    case "clove":
    case "handful":
    case "pinch":
      return 1;
    default:
      return quantity >= 4 ? 1 : 0.5;
  }
}

const FRACTIONS: [number, string][] = [
  [1 / 8, "⅛"],
  [1 / 4, "¼"],
  [1 / 3, "⅓"],
  [1 / 2, "½"],
  [2 / 3, "⅔"],
  [3 / 4, "¾"],
];
const DECIMAL = new Set<Unit>(["g", "kg", "oz", "lb", "ml", "l", "fl_oz"]);

function numberText(value: number, unit: Unit): string {
  const whole = Math.floor(value + 0.005);
  const rest = value - whole;
  if (!DECIMAL.has(unit) && rest > 0.05) {
    const near = FRACTIONS.find(([part]) => Math.abs(part - rest) < 0.02);
    if (near) return `${whole || ""}${near[1]}`;
  }
  return String(Math.round(value * 100) / 100);
}

export const amountText = (quantity: number, unit: Unit): string =>
  `${numberText(quantity, unit)} ${unitLabel(unit, quantity)}`.trim();

/** The planner rounds plates, so a factor this close to 1 is the recipe itself. */
export const isWholeRecipe = (factor: number) => Math.abs(factor - 1) < 0.02;

/** The recipe's own amount stays as written. A changed one is rounded to what a cook can measure, and is never nothing. */
export function scaledText(
  quantity: number,
  unit: Unit,
  factor: number,
): string {
  if (isWholeRecipe(factor)) return amountText(quantity, unit);
  const scaled = quantity * factor;
  if (unit === "tbsp" && scaled < 0.9)
    return scaledText(quantity * 3, "tsp", factor);
  if (unit === "tsp" && scaled >= 4.5)
    return scaledText(quantity / 3, "tbsp", factor);
  const step = stepOf(scaled, unit);
  return amountText(Math.max(step, Math.round(scaled / step) * step), unit);
}

/** The left column of an ingredient. Empty for "to taste". */
export function lineAmount(
  line: Pick<AmountLine, "quantity" | "unit" | "grams" | "factor">,
): string {
  if (line.unit === "to_taste") return "";
  if (line.quantity !== null)
    return scaledText(line.quantity, line.unit, line.factor);
  if (line.grams !== null) return scaledText(line.grams, "g", line.factor);
  return unitLabel(line.unit);
}

/** One line of the list. Long words go to the food, "2 | handfuls of basil", so that the left column stays narrow. */
export function lineText(line: AmountLine): { amount: string; name: string } {
  const amount = lineAmount(line);
  const long = amount.match(/^(\S+) (handfuls?|bunch(?:es)?)$/);
  return long?.[1] && long[2]
    ? { amount: long[1], name: `${long[2]} of ${lowerFirst(line.name)}` }
    : { amount, name: line.name };
}

/** The recipe's ingredients with today's amounts. `factors` = recipe part -> how much of it is cooked; null = the recipe itself. */
export function amountLines(
  components: {
    id: string;
    name: string;
    ingredients: Pick<
      RecipeForm["components"][number]["ingredients"][number],
      "food" | "quantity" | "unit" | "grams"
    >[];
  }[],
  factors: Map<string, number> | null,
): AmountLine[] {
  // A part that was added to the recipe after the meal was planned follows the others.
  const known = [...(factors?.values() ?? [])];
  const usual = known.reduce((a, b) => a + b, 0) / known.length || 1;
  return components.flatMap((part) =>
    part.ingredients.map(({ food, quantity, unit, grams }) => ({
      name: food.name,
      part: part.name,
      quantity,
      unit,
      grams,
      factor: factors ? (factors.get(part.id) ?? usual) : 1,
    })),
  );
}

/* ---------- amounts inside the text of a step ---------- */

/** Words that say how a food is, not which food. "Fresh parsley" is not the fresh basil. */
const NOT_A_FOOD = new Set(
  "and the with for from into of or a an fresh dry dried canned whole large small medium ground raw frozen chopped red green white black yellow brown sweet hot cold warm extra virgin low free organic plain crushed sliced diced minced grated cooked boneless skinless lean light dark baby greek half all until cut cup bowl pan vegetable vegetables".split(
    " ",
  ),
);
/** Two onions, one onion. */
const singular = (word: string) =>
  word
    .replace(/(ea|oa)ves$/i, "$1f")
    .replace(/(sh|ch|o)es$/i, "$1")
    .replace(/ies$/i, "y")
    .replace(/s$/i, "");
const plural = (word: string) =>
  /s$/i.test(word)
    ? word
    : word
        .replace(/(ea|oa)f$/i, "$1ve")
        .replace(/((?:tomat|potat)o|sh|ch)$/i, "$1e")
        .replace(/([^aeiou])y$/i, "$1ie")
        .concat("s");
const wordsOf = (text: string): string[] =>
  text.toLowerCase().match(/\p{L}{3,}/gu) ?? [];
const foodWords = (text: string): string[] =>
  wordsOf(text)
    .filter((word) => !NOT_A_FOOD.has(word))
    .map(singular);

/** How well a text names a food: 0 = not at all, 1 = with all its words. */
function namedIn(text: string, name: string): number {
  const said = new Set(foodWords(text));
  const words = [...new Set(foodWords(name))];
  if (words.length === 0) return 0;
  return words.filter((word) => said.has(word)).length / words.length;
}

/** The lines a piece of text names best. More than one = the same food in two parts, or a tie. */
function bestLines<Line extends AmountLine>(
  text: string,
  lines: Line[],
): Line[] {
  const scored = lines.map((line) => ({ line, s: namedIn(text, line.name) }));
  const best = Math.max(0, ...scored.map(({ s }) => s));
  return best === 0
    ? []
    : scored.filter(({ s }) => s === best).map(({ line }) => line);
}

const UNIT_WORDS: [Unit, string][] = [
  ["kg", "kg|kilos?|kilograms?"],
  ["g", "g|grams?|gr"],
  ["ml", "ml|milliliters?|millilitres?"],
  ["l", "l|liters?|litres?"],
  ["fl_oz", "fl\\.? ?oz|fluid ounces?"],
  ["oz", "oz|ounces?"],
  ["lb", "lbs?|pounds?"],
  ["tbsp", "tbsps?|tablespoons?"],
  ["tsp", "tsps?|teaspoons?"],
  ["cup", "cups?"],
  ["glass", "glass(?:es)?"],
  ["clove", "cloves?"],
  ["slice", "slices?"],
  ["can", "cans?"],
  ["bunch", "bunch(?:es)?"],
  ["handful", "handfuls?"],
];
/** Without a food behind them these can also mean something else ("cut into 4 slices"). */
const COUNTED = new Set<Unit>(["clove", "slice", "can", "bunch", "handful"]);
const NUMBER =
  "\\d+\\s+\\d+/\\d+|\\d+/\\d+|\\d+(?:[.,]\\d+)?\\s?[⅛¼⅓½⅔¾]|\\d+(?:[.,]\\d+)?|[⅛¼⅓½⅔¾]";
const AMOUNT = new RegExp(
  `(?<![\\p{L}\\d.,/])(${NUMBER})(?:\\s*(?:-|–|to)\\s*(${NUMBER}))?(?![\\d/⅛¼⅓½⅔¾])(?:\\s*(${UNIT_WORDS.map(([, words]) => words).join("|")})(?![\\p{L}]))?`,
  "giu",
);
/** "Pieces of 30 g each", "a 2 l pot": a size, not an amount. */
const SIZE_AFTER =
  /^\s*(?:each|apiece|per|at a time|(?:\p{L}+\s)?(?:pot|pan|saucepan|skillet|dish|tin|bowl|jar|casserole)\b)/iu;
const SIZE_BEFORE = /(?:each|every|per)\s*$/i;

/** "1 1/2", "1½", "0,5". */
export function parseNumber(text: string): number {
  let sum = 0;
  let rest = text;
  for (const [value, sign] of FRACTIONS)
    if (rest.includes(sign)) {
      sum += value;
      rest = rest.replace(sign, " ");
    }
  for (const part of rest.trim().split(/\s+/).filter(Boolean)) {
    const [top = "0", bottom] = part.replace(",", ".").split("/");
    sum += Number(top) / Number(bottom ?? 1);
  }
  return sum;
}
const unitOf = (word: string | undefined): Unit | null =>
  word === undefined
    ? null
    : (UNIT_WORDS.find(([, words]) =>
        new RegExp(`^(?:${words})$`, "i").test(word),
      )?.[0] ?? null);

/** "1 red bell pepper" becomes "1½ red bell peppers": the last word of the food changes when one becomes many, or many one. */
function inNumber(phrase: string, name: string, from: number, to: number) {
  if (from > 1 === to > 1) return phrase;
  const words = [...phrase.matchAll(/\p{L}+/gu)].slice(0, 5);
  const noun = words.findLast(([word]) => namedIn(word, name) > 0);
  if (!noun) return phrase;
  const word = to > 1 ? plural(noun[0]) : singular(noun[0]);
  return (
    phrase.slice(0, noun.index) +
    word +
    phrase.slice(noun.index + noun[0].length)
  );
}

/** All parts together, by weight: for an amount that belongs to no part, such as the water of a soup. */
function commonFactor(lines: AmountLine[]): number {
  const total = lines.reduce((sum, { grams }) => sum + (grams ?? 0), 0);
  if (total === 0) return lines[0]?.factor ?? 1;
  return (
    lines.reduce((sum, { grams, factor }) => sum + (grams ?? 0) * factor, 0) /
    total
  );
}

/** Olive oil for the chicken and for the salad: the step names the part itself, or something else that only this part has. */
function isPartOf(
  text: string,
  line: AmountLine,
  lines: AmountLine[],
): boolean {
  const said = new Set(wordsOf(text).map(singular));
  return (
    wordsOf(line.part).some((word) => said.has(singular(word))) ||
    lines.some(
      (other) =>
        other.part === line.part &&
        other.name !== line.name &&
        namedIn(text, other.name) > 0,
    )
  );
}

/** Where the food begins in "200 g rice". 0 = no amount in front. */
export function startOfName(text: string): number {
  const [match] = text.matchAll(AMOUNT);
  if (!match || text.slice(0, match.index).trim()) return 0;
  const end = match.index + match[0].length;
  return end + (text.slice(end).match(/^\s*(?:of\s+)?/i)?.[0].length ?? 0);
}

/** "Simmer for 10 to 12 minutes": the timer rings at the earlier time. null = nothing to wait for. */
export function minutesIn(text: string): number | null {
  const [, number, word] =
    text.match(
      new RegExp(
        `(${NUMBER})(?:\\s*(?:-|–|to)\\s*(?:${NUMBER}))?[\\s-]*(min(?:ute)?s?|hours?|hrs?)(?!\\p{L})`,
        "iu",
      ),
    ) ?? [];
  const minutes = Math.round(
    parseNumber(number ?? "") * (/^h/i.test(word ?? "") ? 60 : 1),
  );
  return minutes > 0 && minutes <= 1440 ? minutes : null;
}

/** What somebody types into one field: "200 g rice", "2 onions, diced", "salt". */
export function parseLine(text: string): {
  quantity: number | null;
  unit: Unit;
  name: string;
  preparation: string | null;
} {
  const line = text.trim();
  const start = startOfName(line);
  const hasNumber = start > 0;
  const [match] = line.matchAll(AMOUNT);
  const [name = "", ...how] = line.slice(start).split(",");
  const clean = name.trim();
  return {
    quantity: hasNumber ? parseNumber(match?.[1] ?? "") || null : null,
    unit: hasNumber ? (unitOf(match?.[3]) ?? "piece") : "to_taste",
    name: clean.charAt(0).toUpperCase() + clean.slice(1),
    preparation: how.join(",").trim() || null,
  };
}

/** The food stands behind its amount, in the next few words and before the sentence goes on. */
const foodAfter = (rest: string): string =>
  rest.match(
    /^(?:\s*(?!(?:and|with|in|into|to|for|over|until|then|on)\s)[^\s.,;:()]+){0,6}/u,
  )?.[0] ?? "";

/**
 * The text of a step with the amounts that are cooked today.
 * - An amount with a food behind it follows that food's part: "340 g rice" reads like the ingredient list.
 * - Another weight or volume follows the food that the step is about: "2 cups of water" in the rice step grows with the rice.
 * - A bare number changes only if it is the whole amount of a food: "2 onions". Minutes, degrees and sizes never change.
 */
export function scaleStep(text: string, lines: AmountLine[]): string {
  if (lines.every(({ factor }) => isWholeRecipe(factor))) return text;
  const about = lines.filter((line) => namedIn(text, line.name) > 0);
  const stepFactor = commonFactor(about.length > 0 ? about : lines);
  let out = "";
  let from = 0;
  for (const match of text.matchAll(AMOUNT)) {
    const [whole, low = "", high, word] = match;
    const end = match.index + whole.length;
    const after = text.slice(end);
    if (SIZE_AFTER.test(after) || SIZE_BEFORE.test(text.slice(0, match.index)))
      continue;
    const unit = unitOf(word);
    const phrase = foodAfter(after);
    const quantity = parseNumber(low);
    const near = bestLines(phrase, lines).toSorted(
      (a, b) =>
        Number(isPartOf(text, b, lines)) - Number(isPartOf(text, a, lines)),
    );
    const line =
      near.find(
        (l) => l.quantity === quantity && l.unit === (unit ?? "piece"),
      ) ?? near.find((l) => about.length === 0 || about.includes(l));
    if (unit === null || COUNTED.has(unit)) {
      const isAll =
        line !== undefined &&
        line.quantity === quantity &&
        (unit === null
          ? ["piece", "can", "pack"].includes(line.unit)
          : line.unit === unit);
      if (!isAll || high) continue;
      const amount = scaledText(quantity, unit ?? "piece", line.factor);
      out += text.slice(from, match.index) + amount;
      from = end;
      if (unit !== null) continue;
      out += inNumber(phrase, line.name, quantity, parseNumber(amount));
      from = end + phrase.length;
      continue;
    }
    const factor = line?.factor ?? stepFactor;
    const amount = high
      ? `${numberOnly(quantity, unit, factor)} to ${scaledText(parseNumber(high), unit, factor)}`
      : scaledText(quantity, unit, factor);
    out += text.slice(from, match.index) + amount;
    from = end;
  }
  return out + text.slice(from);
}

const numberOnly = (quantity: number, unit: Unit, factor: number): string => {
  if (isWholeRecipe(factor)) return numberText(quantity, unit);
  const step = stepOf(quantity * factor, unit);
  return numberText(
    Math.max(step, Math.round((quantity * factor) / step) * step),
    unit,
  );
};

/**
 * Many recipes say only "add the onions". For each step: the foods it names for the first time without an amount, with the
 * amount to take, so that nobody has to go back to the list with wet hands. Left out if the words could mean two foods.
 */
export function amountsPerStep(
  steps: { title: string | null; text: string }[],
  lines: AmountLine[],
): string[] {
  const used = new Set<AmountLine>();
  return steps.map(({ title, text }) => {
    const said = `${title ?? ""}. ${text}`.replace(
      /salt and (?:black )?pepper/gi,
      "salt",
    );
    const words = new Set(foodWords(said));
    const heard = (line: AmountLine) =>
      foodWords(line.name).filter((word) => words.has(word));
    /** Another food fits the same words at least as well: "tomatoes" with fresh and canned ones in the recipe. */
    const isUnclear = (line: AmountLine) =>
      lines.some(
        (other) =>
          other.name !== line.name &&
          heard(line).every((word) => heard(other).includes(word)) &&
          namedIn(said, other.name) >= namedIn(said, line.name),
      );
    const named = lines.filter(
      (line) => heard(line).length > 0 && !isUnclear(line),
    );
    const isThisPart = (line: AmountLine) =>
      !lines.some((other) => other !== line && other.name === line.name) ||
      isPartOf(said, line, lines);
    const now = named.filter((line) => !used.has(line) && isThisPart(line));
    for (const line of now) used.add(line);
    return now
      .filter((line) => lineAmount(line) !== "" && !hasAmount(said, line))
      .map((line) => `${lineAmount(line)} ${inSentence(line.name)}`)
      .join(", ");
  });
}

const lowerFirst = (name: string) =>
  name.charAt(0).toLowerCase() + name.slice(1);
/** Inside a sentence: "kidney beans", not "Kidney beans, canned". */
const inSentence = (name: string) => lowerFirst(name.split(",")[0] ?? name);

/** The step already says how much of this food. */
function hasAmount(text: string, line: AmountLine): boolean {
  for (const match of text.matchAll(AMOUNT)) {
    const after = text.slice(match.index + match[0].length);
    if (/^\s*(?:min|sec|hour|°|degrees)/i.test(after)) continue;
    if (namedIn(foodAfter(after), line.name) > 0) return true;
  }
  return false;
}
