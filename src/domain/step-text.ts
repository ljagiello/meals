// Amounts as a cook reads them, and the amounts inside the text of a step when more or less is cooked than the recipe says. Pure.
import type { Unit } from "./drafts.ts";

/* ---------- one amount ---------- */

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

/** Nobody cooks half of these. */
const ONLY_WHOLE =
  /^(?:eggs?|egg (?:yolk|white)s?|bay lea(?:f|ves))\b|\b(?:tortilla|pita|wrap|bun|roll)s?$/i;

/** The smallest difference that makes sense in a kitchen. */
function stepOf(quantity: number, unit: Unit, name: string): number {
  switch (unit) {
    case "g":
    case "ml":
      return quantity >= 20 ? 5 : 1;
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
    case "tsp":
    case "tbsp":
      return 0.25;
    case "slice":
    case "clove":
    case "handful":
    case "pinch":
      return 1;
    default:
      return quantity >= 4 || ONLY_WHOLE.test(name) ? 1 : 0.5;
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
/** "1,910", as everywhere in the app. parseNumber() reads it back. */
const written = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

function numberText(value: number, unit: Unit): string {
  const whole = Math.floor(value + 0.005);
  const rest = value - whole;
  if (!DECIMAL.has(unit) && rest > 0.05) {
    const near = FRACTIONS.find(([part]) => Math.abs(part - rest) < 0.02);
    if (near) return `${whole || ""}${near[1]}`;
  }
  return written.format(value);
}

export const amountText = (quantity: number, unit: Unit): string =>
  `${numberText(quantity, unit)} ${unitLabel(unit, quantity)}`.trim();

/** The planner rounds plates, so a factor this close to 1 is the recipe itself. */
export const isWholeRecipe = (factor: number) => Math.abs(factor - 1) < 0.02;

/** What a cook can measure, and never nothing. */
const rounded = (scaled: number, unit: Unit, name: string): number => {
  const step = stepOf(scaled, unit, name);
  return Math.max(step, Math.round(scaled / step) * step);
};

/**
 * The one rule for a changed amount: the list of ingredients and the text of a step both use it, so they never disagree.
 * The recipe's own amount stays as written.
 */
export function scaledText(
  quantity: number,
  unit: Unit,
  factor: number,
  name = "",
): string {
  if (isWholeRecipe(factor)) return amountText(quantity, unit);
  const scaled = quantity * factor;
  if (unit === "tbsp" && scaled < 0.9)
    return scaledText(quantity * 3, "tsp", factor, name);
  if (unit === "tsp" && scaled >= 4.5)
    return scaledText(quantity / 3, "tbsp", factor, name);
  return amountText(rounded(scaled, unit, name), unit);
}

/* ---------- reading amounts ---------- */

export const UNIT_WORDS: [Unit, string][] = [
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
  ["pack", "packs?|packages?|packets?"],
  ["scoop", "scoops?"],
  ["bunch", "bunch(?:es)?"],
  ["handful", "handfuls?"],
  ["pinch", "pinch(?:es)?"],
];
/** Weights and volumes can be scaled whatever stands behind them. "4 slices" can also mean how to cut. */
const COUNTED = new Set<Unit>([
  "clove",
  "slice",
  "can",
  "pack",
  "scoop",
  "bunch",
  "handful",
  "pinch",
]);
export const unitOf = (word: string | undefined): Unit | null =>
  word === undefined
    ? null
    : (UNIT_WORDS.find(([, words]) =>
        new RegExp(`^(?:${words})$`, "i").test(word),
      )?.[0] ?? null);

export const NUMBER =
  "\\d+\\s+\\d+/\\d+|\\d+/\\d+|\\d+(?:[.,]\\d+)?\\s?[⅛¼⅓½⅔¾]|\\d+(?:[.,]\\d+)?|[⅛¼⅓½⅔¾]";
const IN_WORDS: Record<string, number> = {
  "half a": 0.5,
  "half an": 0.5,
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
};
/** Groups: the number, the end of a range, the unit. */
const amounts = (number: string) =>
  new RegExp(
    `(?<![\\p{L}\\d.,/])(${number})(?:\\s*(?:-|–|to|or)\\s*(${NUMBER}))?(?![\\d/⅛¼⅓½⅔¾])(?:\\s*(${UNIT_WORDS.map(([, words]) => words).join("|")})(?![\\p{L}]))?`,
    "giu",
  );
/** Amounts written with digits: "200 g", "2-3 tbsp", "1½". */
export const AMOUNT = amounts(NUMBER);
const ANY_AMOUNT = amounts(
  `${NUMBER}|(?:half an?|an?|${Object.keys(IN_WORDS).slice(4).join("|")})(?!\\p{L})`,
);

/** "1 1/2", "1½", "0,5", "1,910", "two". */
export function parseNumber(text: string): number {
  const word = IN_WORDS[text.trim().toLowerCase().replace(/\s+/g, " ")];
  if (word !== undefined) return word;
  let sum = 0;
  let rest = text;
  for (const [value, sign] of FRACTIONS)
    if (rest.includes(sign)) {
      sum += value;
      rest = rest.replace(sign, " ");
    }
  for (const part of rest.trim().split(/\s+/).filter(Boolean)) {
    const isInThousands = /^[1-9]\d{0,2},\d{3}$/.test(part);
    const [top = "0", bottom] = part
      .replace(",", isInThousands ? "" : ".")
      .split("/");
    sum += Number(top) / Number(bottom ?? 1);
  }
  return sum;
}

/* ---------- which food a text is about ---------- */

/** Words that say how a food is, not which food. "Fresh parsley" is not the fresh basil. */
const NOT_A_FOOD = new Set(
  "and the with for from into of or a an fresh dry dried canned whole large small medium ground raw frozen chopped red green white black yellow brown sweet hot cold warm extra virgin low free organic plain crushed sliced diced minced grated cooked boneless skinless lean light dark baby greek half all until cut cup bowl pan vegetable vegetables".split(
    " ",
  ),
);
/** Two onions, one onion. But one asparagus, one Swiss, one cookie. */
const singular = (word: string) =>
  /(?:ss|us|is)$/i.test(word)
    ? word
    : word
        .replace(/(ea|oa)ves$/i, "$1f")
        .replace(/(sh|ch|o)es$/i, "$1")
        .replace(/(?<!^p|cook|brown|smooth)ies$/i, "y")
        .replace(/s$/i, "");
/** The name of a food behind "1" or "½": "Red bell peppers" is saved, "Red bell pepper" is read. */
export const nameOfOne = (name: string): string =>
  name.replace(/\p{L}+(?=\s*(?:[,(].*)?$)/u, singular);
/** Somebody types "1 lemon", and "Lemons" are saved. In the database: private.is_same_food(). */
export const isSameFood = (a: string, b: string): boolean => {
  const one = (name: string) => nameOfOne(name.trim()).toLowerCase();
  return one(a) === one(b);
};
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
export const foodWords = (text: string): string[] =>
  wordsOf(text)
    .filter((word) => !NOT_A_FOOD.has(word))
    .map(singular);

/** How well a text names a food: 0 = not at all, 1 = with all its words. */
export function namedIn(text: string, name: string): number {
  const said = new Set(foodWords(text));
  const words = [...new Set(foodWords(name))];
  if (words.length === 0) return 0;
  return words.filter((word) => said.has(word)).length / words.length;
}

/** One ingredient of one part of the dish. */
export type StepIngredient = {
  name: string;
  /** Tells the olive oil of the chicken from the olive oil of the salad. */
  part?: string;
  quantity: number | null;
  unit: Unit;
};

/** The lines a piece of text names best. More than one = the same food in two parts, or a tie. */
function bestLines<Line extends StepIngredient>(
  text: string,
  lines: Line[],
): Line[] {
  const scored = lines.map((line) => ({ line, s: namedIn(text, line.name) }));
  const best = Math.max(0, ...scored.map(({ s }) => s));
  return best === 0
    ? []
    : scored.filter(({ s }) => s === best).map(({ line }) => line);
}

/** The step names the part itself, or something else that only this part has. */
export function isPartOf(
  text: string,
  line: StepIngredient,
  lines: StepIngredient[],
): boolean {
  const said = new Set(wordsOf(text).map(singular));
  return (
    wordsOf(line.part ?? "").some((word) => said.has(singular(word))) ||
    lines.some(
      (other) =>
        other.part === line.part &&
        other.name !== line.name &&
        namedIn(text, other.name) > 0,
    )
  );
}

/** The food stands behind its amount, in the next few words and before the sentence goes on. "1 lb (450 g) chicken" too. */
export const foodAfter = (rest: string): string =>
  rest.match(
    /^(?:\s*\([^)]*\))?(?:\s*(?!(?:and|or|with|in|into|to|for|from|over|until|then|on|at|per)\s)[^\s.,;:()]+){0,6}/u,
  )?.[0] ?? "";

/* ---------- the text of a step ---------- */

export type ScaledStep = {
  /** With the amounts that are cooked today. Exactly as written if `unknown` holds anything: half of the numbers would be worse. */
  text: string;
  /** Amounts that may belong to a food but could not be matched, as they stand in the text. */
  unknown: string[];
};

/** Behind a number: time, heat, length, "2 times". Never an amount. */
const NOT_AN_AMOUNT =
  /^[\s-]*(?:(?:min(?:ute)?s?|sec(?:ond)?s?|hours?|hrs?|days?|weeks?|months?|nights?|degrees|cm|mm|inch(?:es)?|times?|x)\b|[°º"”%×])/i;
/** "200 C", "400 F". A small number in front of a c could be cups. */
const HEAT = /^\s*[CF]\b/i;
/** "Pieces of 30 g each", "a 2 l pot": a size, whatever is cooked. */
const SIZE_AFTER =
  /^\s*(?:each|apiece|per|at a time|(?:\p{L}+\s)?(?:pot|pan|saucepan|skillet|dish|tin|bowl|jar|casserole)\b)/iu;
const SIZE_BEFORE = /(?:each|every|per)\s*$/i;
/** "The 400 g can": the size of what was bought. It says nothing about how many. */
const CONTAINER =
  /^[\s-]*(?:cans?|tins?|jars?|packs?|packages?|packets?|bags?|boxe?s?|bottles?|cartons?)\b/i;
/** "Into 4 strips", "2 forks", "in 3 batches": counts of something that nobody buys. */
const OTHER_COUNT =
  /^\s*(?:(?:equal|even|large|small|big|medium|deep|wide|clean|separate|thin|thick|long|short|shallow|baking|serving|sheet|soup|other|different|open|wooden)\s+){0,2}(?:pieces?|parts?|batch(?:es)?|layers?|rows?|sides?|halves|half|quarters?|thirds?|strips?|chunks?|cubes?|wedges?|rounds?|sticks?|ways?|goes|turns?|people|persons?|plates?|bowls?|pans?|pots?|sheets?|trays?|racks?|skillets?|forks?|spoons?|spatulas?|towels?|burners?|fingers?|hands?|ends?|steps?|more|others?)\b/i;
const COUNT_BEFORE =
  /\b(?:into|for|every|step|serves|last|first|mark|level|setting|speed)\s+$/i;
/** "Shape 8 patties": more meat, more patties. */
const MADE =
  /^\s*(?:\p{L}+\s+)?(?:patt(?:y|ies)|burgers?|(?:meat)?balls?|dumplings?|pancakes?|rolls?|servings?|portions?|skewers?)\b/iu;

type Line = StepIngredient & { factor: number };
type Found = {
  start: number;
  end: number;
  /** "a", "an" or "one": often no amount at all. */
  isArticle: boolean;
  quantity: number;
  /** The end of a range. */
  high: number | null;
  unit: Unit | null;
  before: string;
  after: string;
};
const LEAVE = "leave";
const UNKNOWN = "unknown";
type Edit = { start: number; end: number; text: string };

/** All of them grow alike, or null. */
function commonFactor(lines: Line[]): number | null {
  const [first] = lines;
  return first &&
    lines.every(({ factor }) => Math.abs(factor - first.factor) < 0.005)
    ? first.factor
    : null;
}

/** One line of several that fit; null = they grow differently and the step does not say which one it means. */
function pick(text: string, fitting: Line[], lines: Line[]): Line | null {
  for (const some of [
    fitting,
    fitting.filter((line) => isPartOf(text, line, lines)),
  ])
    if (some[0] && commonFactor(some) !== null) return some[0];
  return null;
}

/** "2 onions" where the list says 2 onions: all of it. */
const isAllOf = ({ quantity, unit, high }: Found, line: StepIngredient) =>
  high === null &&
  line.quantity === quantity &&
  (unit === null
    ? ["piece", "can", "pack"].includes(line.unit)
    : line.unit === unit);

/** What happens to one amount: the food it belongs to, a plain factor, or nothing. */
function judge(
  found: Found,
  previous: Found | undefined,
  text: string,
  lines: Line[],
): Line | number | typeof LEAVE | typeof UNKNOWN {
  const { quantity, unit, before, after, isArticle } = found;
  if (NOT_AN_AMOUNT.test(after) || (quantity >= 50 && HEAT.test(after)))
    return LEAVE;
  if (SIZE_AFTER.test(after) || SIZE_BEFORE.test(before)) return LEAVE;
  if (unit === "pinch") return LEAVE;

  const isWeight = unit !== null && !COUNTED.has(unit);
  if (previous && isWeight) {
    // "1 can (400 g)" is the size of the can, "1 lb (450 g)" says the same thing twice.
    const between = text.slice(previous.end, found.start);
    if (/^[^.;()]*\(\s*(?:about|approx\.?|ca\.?|~)?\s*$/i.test(between)) {
      if (previous.unit !== null && !COUNTED.has(previous.unit))
        return judge(previous, undefined, text, lines);
      return previous.unit === "can" ||
        previous.unit === "pack" ||
        /^\s*\(/.test(between)
        ? LEAVE
        : UNKNOWN;
    }
  }

  const phrase = foodAfter(after);
  const near = bestLines(phrase, lines);
  const isExact = (line: Line) => isAllOf(found, line);
  if (isWeight) {
    if (CONTAINER.test(after)) return UNKNOWN;
    if (near.length > 0) {
      const exact = near.filter(isExact);
      return pick(text, exact.length > 0 ? exact : near, lines) ?? UNKNOWN;
    }
    // "2 cups of water" grows with the food of its step. Salt says nothing: it is in every part.
    const about = lines.filter(
      (line) => line.quantity !== null && namedIn(text, line.name) > 0,
    );
    return commonFactor(about.length > 0 ? about : lines) ?? UNKNOWN;
  }

  // "2 onions" and "3 cloves garlic" only if that is all of it: "2 onion rings" and "1 of the onions" are something else.
  const isPieceOf =
    isArticle && /\b(?:half|halves|wedge|slice|sauce)\b/i.test(phrase);
  const exact = isPieceOf ? [] : near.filter(isExact);
  if (exact.length > 0) return pick(text, exact, lines) ?? UNKNOWN;
  if (isArticle) return LEAVE;
  if (near.length === 0 && unit !== null) {
    // "Crush 2 cloves."
    const only = lines.filter(isExact);
    if (only.length === 1 && only[0]) return only[0];
  }
  if (MADE.test(after)) return UNKNOWN;
  if (OTHER_COUNT.test(after) || COUNT_BEFORE.test(before)) return LEAVE;
  // "⅓ of the sauce"
  if (unit === null && quantity < 1 && /^\s*of\b/i.test(after)) return LEAVE;
  return UNKNOWN;
}

/** Every amount in a text, and what it is. */
function amountsIn(text: string, lines: Line[]) {
  let previous: Found | undefined;
  return [...text.matchAll(ANY_AMOUNT)].map((match) => {
    const [whole, low = "", high, word] = match;
    const end = match.index + whole.length;
    const found: Found = {
      start: match.index,
      end,
      isArticle: /^(?:an?|one)$/i.test(low),
      quantity: parseNumber(low),
      high: high ? parseNumber(high) : null,
      unit: unitOf(word),
      before: text.slice(0, match.index),
      after: text.slice(end),
    };
    const answer = judge(found, previous, text, lines);
    previous = found;
    return { found, answer };
  });
}

function edited(text: string, edits: Edit[]): string {
  let out = "";
  let at = 0;
  for (const edit of edits) {
    out += text.slice(at, edit.start) + edit.text;
    at = edit.end;
  }
  return out + text.slice(at);
}

/** "1 red bell pepper" becomes "1½ red bell peppers": the last word of the food changes when one becomes many, or many one. */
function nounEdit(found: Found, name: string, to: number): Edit[] {
  if (found.quantity > 1 === to > 1) return [];
  const words = [...foodAfter(found.after).matchAll(/\p{L}+/gu)].slice(0, 5);
  const noun = words.findLast(([word]) => namedIn(word, name) > 0);
  if (!noun) return [];
  const [word] = noun;
  const start = found.end + noun.index;
  const text = to > 1 ? plural(word) : singular(word);
  return [{ start, end: start + word.length, text }];
}

/**
 * The text of a step with the amounts that are cooked today. `factor` = how much of the recipe is cooked, one number for the
 * whole dish or one per ingredient, because the parts of a dish can grow differently.
 * - An amount with a food behind it follows that food and reads exactly like the list of ingredients.
 * - Another weight or volume ("2 cups of water") follows the foods of its step.
 * - A count changes only if it is the whole amount of a food: "2 onions". Minutes, heat and sizes never change.
 * - Anything else that could be an amount is reported in `unknown`, and the text stays as written.
 */
export function scaleStepText<Ingredient extends StepIngredient>(
  text: string,
  ingredients: Ingredient[],
  factor: number | ((ingredient: Ingredient) => number),
): ScaledStep {
  const lines: Line[] = ingredients.map((ingredient) => ({
    ...ingredient,
    factor: typeof factor === "number" ? factor : factor(ingredient),
  }));
  if (lines.every((line) => isWholeRecipe(line.factor)))
    return { text, unknown: [] };
  const edits: Edit[] = [];
  const unknown: string[] = [];
  for (const { found, answer } of amountsIn(text, lines)) {
    if (answer === LEAVE) continue;
    if (answer === UNKNOWN) {
      const whole = text.slice(found.start, found.end);
      unknown.push(`${whole}${foodAfter(found.after)}`.trim());
      continue;
    }
    const by = typeof answer === "number" ? answer : answer.factor;
    if (isWholeRecipe(by)) continue;
    const name = typeof answer === "number" ? "" : answer.name;
    const unit = found.unit ?? "piece";
    const amount = scaledText(found.high ?? found.quantity, unit, by, name);
    const from = rounded(found.quantity * by, unit, name);
    edits.push({
      start: found.start,
      end: found.end,
      text:
        found.high === null ? amount : `${numberText(from, unit)} to ${amount}`,
    });
    if (found.unit === null)
      edits.push(...nounEdit(found, name, parseNumber(amount)));
  }
  if (unknown.length > 0) return { text, unknown };
  return { text: edited(text, edits), unknown };
}

/**
 * The recipe itself is changed: 600 g of rice instead of 300. Where a step says all of the old amount, "Rinse 300 g rice", it says the
 * new one. `ingredients` = the list before the change, `changed` = one of them. What is not clear stays as it is.
 */
export function stepWithNewAmount<Ingredient extends StepIngredient>(
  text: string,
  ingredients: Ingredient[],
  changed: Ingredient,
  to: { quantity: number; unit: Unit },
): string {
  // Any other factor than that of the others: an amount that could belong to two lines is then not clear.
  const lines = ingredients.map((ingredient) => ({
    ...ingredient,
    factor: ingredient === changed ? 2 : 1,
  }));
  const line = lines[ingredients.indexOf(changed)];
  const edits = amountsIn(text, lines).flatMap(({ found, answer }): Edit[] =>
    line && answer === line && isAllOf(found, line)
      ? [
          {
            start: found.start,
            end: found.end,
            text: amountText(to.quantity, to.unit),
          },
          ...(found.unit === null || to.unit === "piece"
            ? nounEdit(found, line.name, to.quantity)
            : []),
        ]
      : [],
  );
  return edited(text, edits);
}
