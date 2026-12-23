// Between the stored draft and the recipe editor: what the editor shows, and what Save writes. Pure.
import type { Aisle, SaveImportInput } from "@/domain/drafts";
import {
  type FormIngredient,
  formIngredient,
  type RecipeForm,
  toRecipe,
} from "@/features/recipes/recipe-form";
import { aliasKey, nameKey } from "./alias";
import { siteOf } from "./new-import";
import type { RecipeReview, ReviewLine } from "./stored-draft";
import type { ImportState } from "./use-import";

const COUNTED = new Set<Aisle>(["produce", "bakery", "dairy_eggs", "canned"]);
function questionText(line: ReviewLine): string | null {
  const { question, food, newFood, unit } = line;
  switch (question) {
    case "none":
      return null;
    case "line":
      return "Is this right?";
    case "which":
      return "Which one?";
    case "amount":
      return unit === "piece" ||
        food.measures.some((measure) => measure.unit === "piece") ||
        (newFood && COUNTED.has(newFood.aisle))
        ? "How many?"
        : "How much?";
  }
}

/** Nobody says for how many it is: the editor needs a number, and the note asks to look at it. */
export const USUAL_SERVINGS = 4;

const keyOf = (part: { id: string }, index: number) => `${part.id}/${index}`;

/** Lines with a question stand first in their part. */
export function formOf(
  review: RecipeReview,
  source: Pick<ImportState, "id" | "sourceType" | "sourceUrl">,
): RecipeForm {
  return {
    id: review.id,
    title: review.title,
    shortTitle: review.shortTitle,
    servings: review.servings ?? USUAL_SERVINGS,
    totalMinutes: review.totalMinutes,
    slots: review.slots,
    tags: review.tags,
    components: review.parts.map((part) => {
      const lines = part.lines.map(
        (line, i): FormIngredient => ({
          ...formIngredient({
            food: { ...line.food, isNew: line.newFood !== null },
            quantity: line.quantity,
            unit: line.unit,
            gramsPerUnit: line.gramsPerUnitEstimate,
            preparation: line.preparation,
            optional: line.optional,
            question: questionText(line),
            source: line.question === "none" ? null : line.text || null,
            similar: line.similar.map((food) => ({ ...food, isNew: false })),
          }),
          key: keyOf(part, i),
        }),
      );
      return {
        id: part.id,
        name: part.name,
        role: part.role,
        cookedWeightG: null,
        ingredients: [
          ...lines.filter((line) => line.question !== null),
          ...lines.filter((line) => line.question === null),
        ],
      };
    }),
    steps: review.steps.map((step, i) => ({
      ...step,
      key: `${review.id}/${i}`,
    })),
    sourceType: source.sourceType,
    sourceUrl: source.sourceUrl,
    sourceSite: source.sourceUrl && siteOf(source.sourceUrl),
    statedPerServing: review.statedPerServing,
    photoId: null,
    importId: source.id,
  };
}

/** Adds one reviewed recipe to what Save writes. */
export function toSave(
  reviews: { review: RecipeReview; form: RecipeForm }[],
): SaveImportInput {
  const input: SaveImportInput = {
    products: [],
    nutrition: [],
    aliases: [],
    recipes: [],
    stock: [],
  };
  for (const { review, form } of reviews) {
    const read = new Map(
      review.parts.flatMap((part) =>
        part.lines.map((line, i) => [keyOf(part, i), line] as const),
      ),
    );
    const found = new Map(
      [...read.values()].flatMap(({ newFood }) =>
        newFood ? [[newFood.id, newFood] as const] : [],
      ),
    );
    const { recipe, newFoods } = toRecipe(form);
    input.recipes.push(recipe);
    for (const food of newFoods) {
      if (input.products.some(({ id }) => id === food.id)) continue;
      // The editor knows only name and measures. The rest was found while reading, and fits as long as the name does.
      const known = found.get(food.id);
      input.products.push(
        known && nameKey(known.name) === nameKey(food.name)
          ? { ...known, name: food.name }
          : food,
      );
    }
    // Somebody said which saved food a name means: next time it is known.
    for (const { key, food } of form.components.flatMap(
      (part) => part.ingredients,
    )) {
      const line = read.get(key);
      if (!line || food.isNew || line.question === "line") continue;
      const alias = aliasKey(line.name);
      if (
        food.id !== line.food.id &&
        alias !== "" &&
        alias !== aliasKey(food.name) &&
        !input.aliases.some((other) => other.alias === alias)
      )
        input.aliases.push({ alias, productId: food.id });
    }
  }
  return input;
}
