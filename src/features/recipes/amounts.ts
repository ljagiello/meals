// Amounts as a cook reads them, and what happens to them when a planned meal cooks more or less than the recipe. Pure.
import type { Unit } from "@/domain/drafts";
import { inUnits, type ShownUnits } from "@/domain/recipe-units";
import {
  AMOUNT,
  foodAfter,
  foodWords,
  isPartOf,
  NUMBER,
  namedIn,
  nameOfOne,
  parseNumber,
  scaledText,
  scaleStepText,
  unitLabel,
  unitOf,
} from "@/domain/step-text";
import type { RecipeForm } from "./recipe-form";

/** One ingredient of one part. `factor` = how much of the recipe's own amount is cooked. */
export type AmountLine = {
  name: string;
  part: string;
  quantity: number | null;
  unit: Unit;
  grams: number | null;
  factor: number;
  productId?: string;
  /** "How many?", while nobody has said it. */
  question?: string | null;
  /** The line in the editor. */
  key?: string;
};

/** The left column of an ingredient. Empty for "to taste". */
export function lineAmount(
  line: Omit<AmountLine, "part">,
  units: ShownUnits,
): string {
  if (line.unit === "to_taste") return "";
  if (line.quantity !== null)
    return inUnits(
      scaledText(line.quantity, line.unit, line.factor, line.name),
      units,
    );
  if (line.grams !== null)
    return inUnits(scaledText(line.grams, "g", line.factor), units);
  return unitLabel(line.unit);
}

/** One line of the list. Long words go to the food, "2 | handfuls of basil", so that the left column stays narrow. */
export function lineText(
  line: AmountLine,
  units: ShownUnits,
): { amount: string; name: string } {
  const amount = lineAmount(line, units);
  const long = amount.match(/^(\S+) (handfuls?|bunch(?:es)?)$/);
  if (long?.[1] && long[2])
    return { amount: long[1], name: `${long[2]} of ${lowerFirst(line.name)}` };
  if (line.unit === "piece" && amount && parseNumber(amount) <= 1)
    return { amount, name: nameOfOne(line.name) };
  // "1 can" stands on the left already.
  const inCan = line.unit === "can" && line.name.match(/^canned (.)(.*)$/i);
  return {
    amount,
    name: inCan ? `${inCan[1]?.toUpperCase()}${inCan[2]}` : line.name,
  };
}

/** The recipe's ingredients with today's amounts. `factors` = recipe part -> how much of it is cooked; null = the recipe itself. */
export function amountLines(
  components: {
    id: string;
    name: string;
    ingredients: (Pick<
      RecipeForm["components"][number]["ingredients"][number],
      "food" | "quantity" | "unit" | "grams"
    > &
      Pick<AmountLine, "question" | "key">)[];
  }[],
  factors: Map<string, number> | null,
): AmountLine[] {
  // A part that was added to the recipe after the meal was planned follows the others.
  const known = [...(factors?.values() ?? [])];
  const usual = known.reduce((a, b) => a + b, 0) / known.length || 1;
  return components.flatMap((part) =>
    part.ingredients.map(({ food, quantity, unit, grams, question, key }) => ({
      name: food.name,
      productId: food.id,
      part: part.name,
      quantity,
      unit,
      grams,
      question,
      key,
      factor: factors ? (factors.get(part.id) ?? usual) : 1,
    })),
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

/** A step as it is cooked today. `isAsWritten` = an amount was not understood, so its numbers are those of the recipe. */
export function stepToday(
  text: string,
  lines: AmountLine[],
  units: ShownUnits,
) {
  const step = scaleStepText(text, lines, ({ factor }) => factor);
  return {
    text: inUnits(step.text, units),
    isAsWritten: step.unknown.length > 0,
  };
}
export const writtenFor = (servings: number) => `Written for ${servings}`;

/**
 * Many recipes say only "add the onions". For each step: the foods it names for the first time without an amount, with the
 * amount to take, so that nobody has to go back to the list with wet hands. Left out if the words could mean two foods.
 */
export function amountsPerStep(
  steps: { title: string | null; text: string }[],
  lines: AmountLine[],
  units: ShownUnits,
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
      .filter(
        (line) => lineAmount(line, units) !== "" && !hasAmount(said, line),
      )
      .map((line) => `${lineAmount(line, units)} ${inSentence(line.name)}`)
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
