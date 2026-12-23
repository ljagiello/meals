// A recipe while it is being typed in, changed or reviewed. Shared by the recipe editor and the review of an import. Pure.
import {
  type ComponentRole,
  type Measure,
  type ProductInput,
  type RecipeIngredientInput,
  RecipeInput,
  type RecipeStep,
  type Unit,
} from "@/domain/drafts";
import { toGrams } from "@/domain/normalize";
import { newFood } from "@/features/imports/food-facts";
import type { parseLine } from "./amounts";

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
  /** What one unit weighs, as the AI or a person guessed it. Used while the food itself does not know. */
  gramsPerUnit: number | null;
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
    // Within what the database takes.
    grams: Math.min(20000, Math.max(0.01, Math.round(known.grams * 100) / 100)),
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
    gramsPerUnit: line.gramsPerUnit ?? null,
    ...gramsOf(line.food, line.quantity, unit, line.gramsPerUnit ?? null),
    preparation: line.preparation || null,
    optional: line.optional ?? false,
    question: line.question ?? null,
  };
}

/** A changed line. The grams follow the amount and the food, and stay as they are when only the words change. */
export function changeLine(
  line: FormIngredient,
  change: Partial<
    Pick<
      FormIngredient,
      "food" | "quantity" | "unit" | "gramsPerUnit" | "preparation"
    >
  >,
): FormIngredient {
  const next = { ...line, ...change, question: null };
  if (Object.keys(change).every((key) => key === "preparation")) return next;
  // A guess is about one unit of one food.
  if (next.unit !== line.unit || next.food.id !== line.food.id)
    next.gramsPerUnit = change.gramsPerUnit ?? null;
  return {
    ...next,
    ...gramsOf(next.food, next.quantity, next.unit, next.gramsPerUnit),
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

/** What a part is on the plate, from its name. The planner needs it to give one person more rice and another more chicken. */
const ROLES: [ComponentRole, RegExp][] = [
  ["sauce", /sauce|dip|dressing|gravy|salsa|pesto|ketchup|yogurt/i],
  [
    "veg",
    /salad|slaw|vegetable|broccoli|carrot|bean|pea|spinach|cabbage|tomato|cucumber|pepper|zucchini|asparagus|beet|fruit|berries|apple/i,
  ],
  [
    "carb",
    /rice|pasta|spaghetti|noodle|potato|bread|toast|tortilla|couscous|quinoa|bulgur|oat|fries|bun|bagel|gnocchi|dumpling|pierogi|pancake|polenta/i,
  ],
  [
    "protein",
    /chicken|turkey|beef|pork|ham|sausage|kielbasa|meat|steak|cutlet|fish|salmon|cod|tuna|shrimp|egg|tofu|tempeh|cheese/i,
  ],
];
export const roleOf = (name: string): ComponentRole =>
  ROLES.find(([, words]) => words.test(name))?.[0] ?? "mixed";

/** A part whose ingredients changed no longer weighs what somebody once measured. */
export function changePart(
  form: RecipeForm,
  id: string,
  change: (part: FormPart) => FormPart,
): RecipeForm {
  const weight = (part: FormPart) =>
    JSON.stringify(part.ingredients.map(({ food, grams }) => [food.id, grams]));
  return {
    ...form,
    components: form.components.map((part) => {
      if (part.id !== id) return part;
      const next = change(part);
      return weight(next) === weight(part)
        ? next
        : { ...next, cookedWeightG: null };
    }),
  };
}

/** The saved food with this name, else a new one. */
export const foodNamed = (name: string, foods: FormFood[]): FormFood =>
  foods.find((food) => food.name.toLowerCase() === name.toLowerCase()) ?? {
    id: crypto.randomUUID(),
    name: name.slice(0, 120),
    measures: [],
    densityGPerMl: null,
    isNew: true,
  };

/** Adds what was typed into the field below a part. "200 g" without a food adds nothing. */
export function addLine(
  part: FormPart,
  typed: ReturnType<typeof parseLine>,
  foods: FormFood[],
): FormPart {
  if (!typed.name) return part;
  return {
    ...part,
    ingredients: [
      ...part.ingredients,
      formIngredient({ ...typed, food: foodNamed(typed.name, foods) }),
    ],
  };
}

/** Saved foods for the words typed so far: those that start with them first. */
export function foodsLike(
  foods: FormFood[],
  text: string,
  limit = 4,
): FormFood[] {
  const wanted = text.trim().toLowerCase();
  if (wanted.length < 2) return [];
  const place = ({ name }: FormFood) => {
    const at = ` ${name.toLowerCase()}`.indexOf(` ${wanted}`);
    return at < 0 ? Number.POSITIVE_INFINITY : at;
  };
  return foods
    .filter((food) => place(food) < Number.POSITIVE_INFINITY)
    .toSorted((a, b) => place(a) - place(b) || a.name.length - b.name.length)
    .slice(0, limit);
}

const newProduct = (food: FormFood): ProductInput => ({
  ...newFood({ id: food.id, name: food.name }),
  densityGPerMl: food.densityGPerMl,
  measures: food.measures,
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
    shortTitle: form.shortTitle?.trim() || null,
    components: parts.map((part) => {
      // One pot needs no name of its own on the screen, but the plates do.
      const name =
        part.name.trim() ||
        (form.shortTitle?.trim() || form.title.trim()).slice(0, 80);
      return {
        ...part,
        name,
        // Somebody who types a recipe in is not asked what is the side dish.
        role:
          form.sourceType === "manual" &&
          parts.length > 1 &&
          part.role === "mixed"
            ? roleOf(name)
            : part.role,
        ingredients: part.ingredients.map(
          ({
            key: _key,
            question: _question,
            gramsPerUnit: _guess,
            food,
            ...line
          }) => ({
            ...line,
            unit:
              line.grams === null && line.unit !== "pinch"
                ? "to_taste"
                : line.unit,
            preparation: line.preparation?.trim() || null,
            productId: food.id,
          }),
        ),
      };
    }),
    steps: form.steps
      .filter((step) => step.text.trim())
      .map(({ key: _key, ...step }) => ({
        ...step,
        title: step.title?.trim() || null,
      })),
  });
  return { recipe, newFoods: [...foods.values()].map(newProduct) };
}
