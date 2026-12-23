// Turns what was read into the recipe that people review: every ingredient points to a food, and doubtful lines carry one question. Pure.

import { starterProduct } from "../../content/starter.ts";
import { cut } from "../../domain/clean-text.ts";
import type {
  Aisle,
  ComponentRole,
  ProductInput,
  RecipeDraft,
  RecipeStep,
  Unit,
} from "../../domain/drafts.ts";
import { toGrams } from "../../domain/normalize.ts";
import { checkAgainst, checkAmount, saneWeight } from "./ai/check-lines.ts";
import type { Raise } from "./ai/generate-recipe.ts";
import { parseIngredientLine, withoutBrackets } from "./ai/ingredient-line.ts";
import type { PageRecipe } from "./ai/page-recipe.ts";
import { checkLines, type LinesDraft } from "./ai/recipe-lines.ts";
import { aisleOf, newFood } from "./food-facts.ts";
import {
  everydayFood,
  type FoodIndex,
  findKnown,
  findSimilar,
  nameKey,
  type SavedFood,
} from "./match-food.ts";
import type {
  LineQuestion,
  RecipeReview,
  ReviewFood,
  ReviewLine,
} from "./stored-draft.ts";

type Row = {
  text: string;
  name: string;
  quantity: number | null;
  unit: Unit;
  aisle?: Aisle;
  gramsPerUnitEstimate?: number | null;
  preparation?: string | null;
  optional?: boolean;
  unclear?: boolean;
  printed?: { quantity: number; unit: Unit };
};
type Part = { name: string; role: ComponentRole; rows: Row[] };

const reviewFood = (food: SavedFood): ReviewFood => ({
  id: food.id,
  name: food.name,
  measures: food.measures,
  densityGPerMl: food.densityGPerMl,
});

const NO_AMOUNT_NEEDED =
  /\b(to taste|for (?:serving|frying|greasing|garnish|dusting|drizzling|sprinkling|the pan)|to serve|garnish|optional|pinch|dash|sprigs?|as needed|cooking spray)\b/i;

function questionFor(
  row: Row,
  isKnown: boolean,
  similar: number,
): LineQuestion {
  if (row.unclear) return "line";
  const noAmount = row.quantity === null || row.quantity <= 0;
  const isSeasoning =
    row.aisle === "spices_sauces" ||
    aisleOf(row.name) === "spices_sauces" ||
    NO_AMOUNT_NEEDED.test(row.text);
  if (noAmount && !isSeasoning && !row.optional) return "amount";
  return !isKnown && similar > 0 ? "which" : "none";
}

/** An everyday food comes with its nutrition and measures; any other one is only a name and an aisle. */
export function foodToMake(name: string, aisle?: Aisle): ProductInput {
  const id = crypto.randomUUID();
  const everyday = everydayFood(name);
  return everyday ? starterProduct(everyday, id) : newFood({ id, name, aisle });
}

/** Matches the lines of one recipe. A food that appears twice in it is created once. */
function lineReviewer(foods: FoodIndex) {
  const created = new Map<string, NonNullable<ReviewLine["newFood"]>>();
  return (read: Row): ReviewLine => {
    // "1 can diced tomatoes" are not the fresh ones.
    const canned = `canned ${read.name}`;
    let row =
      read.unit === "can" && everydayFood(canned)
        ? { ...read, name: canned }
        : read;
    const known = findKnown({ name: row.name }, foods)?.food ?? null;
    const similar = known ? [] : findSimilar({ name: row.name }, foods);
    let made: ReviewLine["newFood"] = null;
    if (!known) {
      const key = everydayFood(row.name) ?? (nameKey(row.name) || row.name);
      made = created.get(key) ?? foodToMake(row.name, row.aisle);
      created.set(key, made);
    }
    const food = known ? reviewFood(known) : made;
    if (!food) throw new Error("Every line has a food");
    // A can of 28 oz is usual for this food, but the recipe says 15 oz: then the weight counts.
    const canG = food.measures.find((m) => m.unit === "can")?.grams ?? 0;
    const printedG = row.printed
      ? toGrams(row.printed.quantity, row.printed.unit, food)?.grams
      : undefined;
    if (row.printed && printedG && canG * (row.quantity ?? 0) > printedG * 1.1)
      row = { ...row, ...row.printed };
    const quantity = row.quantity && row.quantity > 0 ? row.quantity : null;
    const guessed = row.gramsPerUnitEstimate || null;
    const weight = saneWeight(row.unit, guessed);
    // Only a food that nobody knows more about needs the guess.
    if (guessed && !weight && quantity && !toGrams(quantity, row.unit, food))
      row = { ...row, unclear: true };
    return {
      text: row.text,
      name: row.name,
      quantity,
      unit: row.unit,
      gramsPerUnitEstimate: weight,
      preparation: cut(row.preparation?.trim() ?? "", 120) || null,
      optional: row.optional ?? false,
      food: {
        id: food.id,
        name: food.name,
        measures: food.measures,
        densityGPerMl: food.densityGPerMl,
      },
      newFood: made,
      similar: similar.map(reviewFood),
      question: questionFor(row, known !== null, similar.length),
    };
  };
}

/** A recipe has at most five parts; what is left over joins the last one. */
function fewParts(parts: Part[]): Part[] {
  const used = parts.filter((part) => part.rows.length > 0);
  const [first, ...rest] = used.slice(4);
  return first
    ? [
        ...used.slice(0, 4),
        { ...first, rows: [first, ...rest].flatMap((part) => part.rows) },
      ]
    : used;
}

/** "Simmer for 10 to 12 minutes": the timer rings at the earlier time. Hours count too. null = nothing to wait for. */
export function stepMinutes(text: string): number | null {
  const found =
    /(\d+(?:\.\d+)?|½)(?:\s*(?:-|–|to|or)\s*\d+(?:\.\d+)?)?[\s-]*(minutes?|mins?|hours?|hrs?)\b/i.exec(
      text,
    );
  if (!found) return null;
  const amount = found[1] === "½" ? 0.5 : Number(found[1]);
  const minutes = Math.round(amount * (/^h/i.test(found[2] ?? "") ? 60 : 1));
  return minutes > 0 && minutes <= 1440 ? minutes : null;
}

const step = (
  text: string,
  title: string | null | undefined,
  minutes: number | null,
): RecipeStep[] =>
  text.trim()
    ? [
        {
          title: cut(title?.trim() ?? "", 60) || null,
          text: cut(text.trim(), 2000),
          minutes: minutes && minutes > 0 && minutes <= 1440 ? minutes : null,
        },
      ]
    : [];

const short = (title: string | undefined, full: string) => {
  const text = cut(title?.trim() ?? "", 40).trim();
  return text && text.toLowerCase() !== full.trim().toLowerCase() ? text : null;
};
const minutes = (n: number | null) =>
  n !== null && n >= 1 && n <= 2880 ? Math.round(n) : null;
const servings = (n: number | null) =>
  n !== null && n > 0 && n <= 50 ? n : null;

/** Where a draft comes from. Photos and texts have lines to compare with; a recipe that AI wrote has none. */
export type Origin =
  | { from: "photo" }
  | { from: "text"; text: string }
  | {
      from: "ai";
      /** Only with "High protein". */
      written: { proteinPerServingG: number | null; raise: Raise[] } | null;
    };

/** Amounts that the source does not say are not taken over. */
function checkedParts(
  { components }: RecipeDraft,
  origin: Origin,
): RecipeDraft["components"] {
  if (origin.from === "ai") return components;
  const rows = components.flatMap((part) => part.ingredients);
  const checked =
    origin.from === "text"
      ? checkAgainst(origin.text, rows)
      : rows.map(checkAmount);
  let at = 0;
  return components.map((part) => {
    const from = at;
    at += part.ingredients.length;
    return { ...part, ingredients: checked.slice(from, at) };
  });
}

/** From photos, pasted text or the recipe-writing step. */
export function reviewDraft(
  draft: RecipeDraft,
  foods: FoodIndex,
  origin: Origin,
): RecipeReview {
  const review = lineReviewer(foods);
  const written = origin.from === "ai" ? origin.written : null;
  const title = cut(draft.title.trim(), 160) || "Recipe";
  return {
    id: crypto.randomUUID(),
    title,
    shortTitle: short(draft.shortTitle, title),
    servings: servings(draft.servings),
    totalMinutes: minutes(draft.totalMinutes),
    slots: draft.slots.length > 0 ? [...new Set(draft.slots)] : ["dinner"],
    tags: draft.tags
      .map((tag) => cut(tag.trim(), 30))
      .filter(Boolean)
      .slice(0, 5),
    parts: fewParts(
      checkedParts(draft, origin).map((part) => ({
        name: part.name,
        role: part.role,
        rows: part.ingredients.map(({ originalText, ...row }) => ({
          ...row,
          text: originalText,
        })),
      })),
    ).map((part) => ({
      id: crypto.randomUUID(),
      name: cut(part.name.trim(), 80) || cut(title, 80),
      role: part.role,
      lines: part.rows.map(review),
    })),
    steps: draft.steps.flatMap((s) =>
      step(s.text, s.title, s.minutes ?? stepMinutes(s.text)),
    ),
    statedPerServing: draft.printedPerServing,
    protein: written
      ? {
          perServingG: written.proteinPerServingG,
          raised: written.raise.map(({ name, fromG, toG }) => ({
            name,
            fromG,
            toG,
          })),
        }
      : null,
  };
}

/** A line that only a person can read: its text is the name, and it carries a question. */
const unread = (text: string): Row => ({
  text,
  name:
    cut(
      withoutBrackets(text)
        .replace(/^[\s\d½⅓⅔¼¾⅛.,/⁄–-]+(?:inch|cm|oz|ounce|g|lb|pound)?\b/i, "")
        .replace(/,.*$/, "")
        .replace(/\s+/g, " ")
        .trim(),
      120,
    ) || cut(text, 120),
  quantity: null,
  unit: "to_taste",
  unclear: true,
});

const SALT_AND_PEPPER =
  /^(?:(?:kosher|sea|fine|coarse|flaky|table)\s+)*salt\s*(?:and|&|\+|,)\s*(?:(?:freshly|fresh|ground|cracked|black)\s+)*pepper\b/i;

/** Lines of a page read by code alone. "For the sauce:" is the name of a part, not a food. */
function partsByCode(title: string, lines: string[]): Part[] {
  const parts: Part[] = [{ name: title, role: "mixed", rows: [] }];
  for (const text of lines) {
    const heading = /^(?:for (?:the )?)?([^\d:]{2,60}):$/i.exec(
      text.trim(),
    )?.[1];
    if (heading) {
      const name = heading.charAt(0).toUpperCase() + heading.slice(1);
      parts.push({ name, role: "mixed", rows: [] });
      continue;
    }
    const read = parseIngredientLine(text);
    parts
      .at(-1)
      ?.rows.push(
        ...(SALT_AND_PEPPER.test(text.trim())
          ? ["Salt", "Black pepper"].map(
              (name): Row => ({ text, name, quantity: null, unit: "to_taste" }),
            )
          : [read ? { ...read, text } : unread(text)]),
      );
  }
  return parts;
}

/** From a page with recipe data. `sorted` null = AI was not available: code reads the lines it can and asks about the others. */
export function reviewPage(
  page: PageRecipe,
  sorted: LinesDraft | null,
  foods: FoodIndex,
): RecipeReview {
  const review = lineReviewer(foods);
  const title = cut(page.title.trim(), 160) || "Recipe";
  let parts: Part[];
  if (sorted) {
    const { lost, components } = checkLines(sorted, page.lines);
    parts = fewParts(
      components.map((part) => ({
        name: part.name,
        role: part.role,
        rows: part.ingredients.map(({ originalText, ...row }) => ({
          ...row,
          text: originalText,
        })),
      })),
    );
    if (lost.length > 0) {
      parts[0] ??= { name: title, role: "mixed", rows: [] };
      parts[0].rows.push(...lost.map(unread));
    }
  } else parts = fewParts(partsByCode(title, page.lines));
  const titles =
    sorted?.stepTitles.length === page.steps.length ? sorted.stepTitles : [];
  return {
    id: crypto.randomUUID(),
    title,
    shortTitle: short(sorted?.shortTitle, title),
    servings: servings(page.servings),
    totalMinutes: minutes(page.totalMinutes),
    slots: sorted?.slots.length ? [...new Set(sorted.slots)] : ["dinner"],
    tags: [],
    parts: parts.map((part) => ({
      id: crypto.randomUUID(),
      name: cut(part.name.trim(), 80) || cut(title, 80),
      role: part.role,
      lines: part.rows.map(review),
    })),
    steps: page.steps.flatMap((text, i) =>
      step(text, titles[i], stepMinutes(text)),
    ),
    statedPerServing: page.statedPerServing,
    protein: null,
  };
}
