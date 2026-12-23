// A recipe while it is being typed in, changed or reviewed. Shared by the recipe editor and the review of an import. Pure.
import {
  type ComponentRole,
  type Measure,
  ProductInput,
  type RecipeIngredientInput,
  RecipeInput,
  type RecipeStep,
  type Unit,
} from "@/domain/drafts";
import { toGrams } from "@/domain/normalize";

/** What the editor has to know about a food: its name, and what one cup or one piece of it weighs. */
export type FormFood = {
  id: string;
  name: string;
  measures: Measure[];
  densityGPerMl: number | null;
  /** Not saved yet. toRecipe() returns it as a food without nutrition. */
  isNew: boolean;
};
export type FormIngredient = Omit<RecipeIngredientInput, "productId"> & {
  key: string;
  food: FormFood;
  /** Shown in green at the end of the line, such as "How many?". Changing the line answers it. */
  question: string | null;
};
export type FormPart = {
  /** Keep the id of a saved part: planned meals point to it. */
  id: string;
  name: string;
  role: ComponentRole;
  cookedWeightG: number | null;
  ingredients: FormIngredient[];
};
export type FormStep = RecipeStep & { key: string };
export type RecipeForm = Omit<RecipeInput, "components" | "steps"> & {
  components: FormPart[];
  steps: FormStep[];
};

/** Rough weight of one unit when nobody has said better. Always saved as an estimate. */
const ROUGH_G: Partial<Record<Unit, number>> = {
  piece: 100,
  slice: 30,
  clove: 5,
  can: 400,
  pack: 400,
  scoop: 30,
  bunch: 60,
  handful: 30,
};

export function gramsOf(
  food: Pick<FormFood, "measures" | "densityGPerMl">,
  quantity: number | null,
  unit: Unit,
  gramsPerUnit: number | null = null,
): Pick<FormIngredient, "grams" | "gramsSource"> {
  if (quantity === null || unit === "to_taste" || unit === "pinch")
    return { grams: null, gramsSource: "estimate" };
  // Without a density a cup counts as water.
  const known =
    toGrams(quantity, unit, food, gramsPerUnit) ??
    toGrams(
      quantity,
      unit,
      { ...food, densityGPerMl: 1 },
      ROUGH_G[unit] ?? 100,
    );
  if (!known) return { grams: null, gramsSource: "estimate" };
  const isGuess = known.source === "density" && food.densityGPerMl === null;
  return {
    grams: Math.round(known.grams * 100) / 100,
    gramsSource: isGuess ? "estimate" : known.source,
  };
}

/** One line of the recipe. `gramsPerUnit` = the AI's or a person's guess of what one unit weighs. */
export function formIngredient(line: {
  food: FormFood;
  quantity: number | null;
  unit: Unit;
  gramsPerUnit?: number | null;
  preparation?: string | null;
  optional?: boolean;
  question?: string | null;
}): FormIngredient {
  const unit = line.quantity === null ? "to_taste" : line.unit;
  return {
    key: crypto.randomUUID(),
    food: line.food,
    quantity: line.quantity,
    unit,
    ...gramsOf(line.food, line.quantity, unit, line.gramsPerUnit ?? null),
    preparation: line.preparation || null,
    optional: line.optional ?? false,
    question: line.question ?? null,
  };
}

export function emptyRecipe(id: string, title = ""): RecipeForm {
  return {
    id,
    title,
    shortTitle: null,
    servings: 3,
    totalMinutes: null,
    slots: ["dinner"],
    tags: [],
    components: [
      {
        id: crypto.randomUUID(),
        name: "",
        role: "mixed",
        cookedWeightG: null,
        ingredients: [],
      },
    ],
    steps: [],
    sourceType: "manual",
    sourceUrl: null,
    sourceSite: null,
    statedPerServing: [],
    photoId: null,
    importId: null,
  };
}

const newProduct = (food: FormFood): ProductInput =>
  ProductInput.parse({
    id: food.id,
    name: food.name,
    brand: null,
    aisle: "other",
    foodGroup: "other",
    nutritionSource: "missing",
    nutritionRef: null,
    per100g: null,
    densityGPerMl: food.densityGPerMl,
    cookYield: null,
    usableFraction: 1,
    packG: null,
    portionG: null,
    pieceG: null,
    boosterG: null,
    isSupplement: false,
    importId: null,
    measures: food.measures,
    isStaple: false,
    neverBuy: false,
    location: "cupboard",
    barcode: null,
    photoId: null,
    labelAsPrinted: null,
  });

/** What is still missing, in the words of the button that cannot be tapped yet; null = ready to save. */
export function missingIn(form: RecipeForm): string | null {
  if (!form.title.trim()) return "Add a title";
  if (!form.components.some((part) => part.ingredients.length > 0))
    return "Add an ingredient";
  return null;
}

/** What save_recipe() or save_import() gets. Call it only when missingIn() says null. */
export function toRecipe(form: RecipeForm): {
  recipe: RecipeInput;
  newFoods: ProductInput[];
} {
  const parts = form.components.filter((part) => part.ingredients.length > 0);
  const foods = new Map(
    parts.flatMap((part) =>
      part.ingredients.flatMap(({ food }) =>
        food.isNew ? [[food.id, food] as const] : [],
      ),
    ),
  );
  const recipe = RecipeInput.parse({
    ...form,
    components: parts.map((part) => ({
      ...part,
      // One pot needs no name of its own on the screen, but the plates do.
      name: part.name.trim() || (form.shortTitle ?? form.title).slice(0, 80),
      ingredients: part.ingredients.map(
        ({ key: _key, question: _question, food, ...line }) => ({
          ...line,
          productId: food.id,
        }),
      ),
    })),
    steps: form.steps
      .filter((step) => step.text.trim())
      .map(({ key: _key, ...step }) => step),
  });
  return { recipe, newFoods: [...foods.values()].map(newProduct) };
}
