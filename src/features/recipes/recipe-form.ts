// A recipe while it is being typed in, changed or reviewed. Shared by the recipe editor and the review of an import. Pure.
import {
  type Aisle,
  type ComponentRole,
  type Measure,
  type ProductInput,
  type RecipeIngredientInput,
  RecipeInput,
  type RecipeStep,
  type Unit,
} from "@/domain/drafts";
import { toGrams } from "@/domain/normalize";
import { isSameFood, stepWithNewAmount } from "@/domain/step-text";
import { newFood } from "@/features/imports/food-facts";
import { minutesIn, parseLine } from "./amounts";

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
  /** The line as the page or the photo says it, to compare. */
  source?: string | null;
  /** Saved foods it could be instead, best first. Offered while the line has a question. */
  similar?: FormFood[];
  /** Still in the field "Another food instead". */
  typed?: string;
};
export type FormPart = {
  /** Keep the id of a saved part: planned meals point to it. */
  id: string;
  name: string;
  role: ComponentRole;
  cookedWeightG: number | null;
  ingredients: FormIngredient[];
  /** Added in the editor and not saved yet: its role follows its name. A saved or imported part keeps its role. */
  isAdded?: boolean;
  /** Still in the field "Add an ingredient" of this part. */
  typed?: string;
};
export type FormStep = RecipeStep & { key: string };
export type RecipeForm = Omit<RecipeInput, "components" | "steps"> & {
  components: FormPart[];
  steps: FormStep[];
  /** Still in the field "Add a step". */
  typed?: string;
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

/** What the database can hold. */
const withinReach = (quantity: number | null) =>
  quantity && Math.min(20000, Math.max(0.01, quantity));

/** One line of the recipe. `gramsPerUnit` = the AI's or a person's guess of what one unit weighs. */
export function formIngredient(line: {
  food: FormFood;
  quantity: number | null;
  unit: Unit;
  gramsPerUnit?: number | null;
  preparation?: string | null;
  optional?: boolean;
  question?: string | null;
  source?: string | null;
  similar?: FormFood[];
}): FormIngredient {
  const quantity = withinReach(line.quantity);
  const unit = quantity === null ? "to_taste" : line.unit;
  return {
    key: crypto.randomUUID(),
    food: line.food,
    quantity,
    unit,
    gramsPerUnit: line.gramsPerUnit ?? null,
    ...gramsOf(line.food, quantity, unit, line.gramsPerUnit ?? null),
    preparation: line.preparation?.slice(0, 120) || null,
    optional: line.optional ?? false,
    question: line.question ?? null,
    source: line.source ?? null,
    similar: line.similar ?? [],
  };
}

const COUNTED = new Set<Aisle>(["produce", "bakery", "dairy_eggs", "canned"]);
/** The question about a line without an amount: peppers are counted, flour is not. */
export const amountQuestion = (food: {
  measures: Pick<Measure, "unit">[];
  aisle: Aisle | null;
}) =>
  food.measures.some(({ unit }) => unit === "piece") ||
  (food.aisle && COUNTED.has(food.aisle))
    ? "How many?"
    : "How much?";

/** Another food or "diced" does not say how many. */
export const asksAmount = ({ question }: Pick<FormIngredient, "question">) =>
  question === "How many?" || question === "How much?";

/** Saved with the line, so that the recipe asks again. "Which one?" is about the food: salt to taste stays salt to taste. */
const isAmountOpen = (line: FormIngredient) =>
  line.grams === null &&
  (asksAmount(line) || line.question === "Is this right?");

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
  const isAnswered =
    !asksAmount(line) || change.quantity != null || change.unit === "to_taste";
  const next = {
    ...line,
    ...change,
    question: isAnswered ? null : line.question,
  };
  next.quantity = withinReach(next.quantity);
  if (Object.keys(change).every((key) => key === "preparation")) return next;
  // A guess is about one unit of one food.
  if (next.unit !== line.unit || next.food.id !== line.food.id)
    next.gramsPerUnit = change.gramsPerUnit ?? null;
  return {
    ...next,
    ...gramsOf(next.food, next.quantity, next.unit, next.gramsPerUnit),
  };
}

/** The steps say the amount too, "Rinse 300 g rice". Where they mean all of a line, they follow when that line is changed. */
export function stepsFollow(
  form: RecipeForm,
  before: FormIngredient,
): RecipeForm {
  const lines = form.components.flatMap(({ name: part, ingredients }) =>
    ingredients.map((now) => ({
      now,
      part,
      name: now.food.name,
      quantity: now.key === before.key ? before.quantity : now.quantity,
      unit: now.key === before.key ? before.unit : now.unit,
    })),
  );
  const changed = lines.find(({ now }) => now.key === before.key);
  if (!changed || changed.now.food.id !== before.food.id) return form;
  const { quantity, unit } = changed.now;
  if (
    quantity === null ||
    (quantity === before.quantity && unit === before.unit)
  )
    return form;
  return {
    ...form,
    steps: form.steps.map((step) => ({
      ...step,
      text: stepWithNewAmount(step.text, lines, changed, { quantity, unit }),
    })),
  };
}

export function emptyRecipe(id: string, title = ""): RecipeForm {
  return {
    id,
    title: title.slice(0, 160),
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
        isAdded: true,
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

const words = (list: string) => new RegExp(`\\b(?:${list})(?:e?s)?\\b`, "i");
const DISH = words("stew|soup|curry|curries|chili|casserole");
const SAUCE = words(
  "sauce|dip|dressing|gravy|salsa|pesto|ketchup|yogurt|sour cream|mustard|mayonnaise",
);
const CARB = words(
  "rice|pasta|spaghetti|noodle|potato|mash|bread|toast|tortilla|pita|couscous|quinoa|bulgur|oat|fries|bun|bagel|baguette|gnocchi|dumpling|pierogi|pancake|polenta",
);
const PROTEIN = words(
  "chicken|turkey|beef|pork|ham|bacon|sausage|kielbasa|meat|meatball|steak|cutlet|fish|salmon|cod|tuna|shrimp|egg|tofu|tempeh|cheese|lentil",
);
const VEG = words(
  "salad|slaw|vegetable|veggie|broccoli|cauliflower|carrot|bean|pea|spinach|cabbage|tomato|cucumber|pepper|zucchini|eggplant|asparagus|beet|mushroom|avocado|corn|fruit|apple|banana|\\w*berry|\\w*berries",
);
/** What a part is on the plate, from its name. The planner needs it to give one person more rice and another more chicken. */
export function roleOf(name: string): ComponentRole {
  if (DISH.test(name)) return "mixed";
  const isProtein = PROTEIN.test(name);
  if (SAUCE.test(name)) return isProtein ? "protein" : "sauce";
  if (CARB.test(name)) return isProtein ? "mixed" : "carb";
  if (isProtein) return "protein";
  return VEG.test(name) ? "veg" : "mixed";
}

/** Everything a name can mean while this recipe is edited: the saved foods, and the new ones that already stand in it. */
export const foodsFor = (saved: FormFood[], form: RecipeForm): FormFood[] => [
  ...saved,
  ...new Map(
    form.components.flatMap((part) =>
      part.ingredients.flatMap(({ food }) =>
        food.isNew ? [[food.id, food] as const] : [],
      ),
    ),
  ).values(),
];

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

/** The saved food with this name, or with the same name for one or many; else a new one. */
export const foodNamed = (name: string, foods: FormFood[]): FormFood =>
  foods.find((food) => food.name.toLowerCase() === name.toLowerCase()) ??
  foods.find((food) => isSameFood(food.name, name)) ?? {
    id: crypto.randomUUID(),
    name: name.slice(0, 120),
    measures: [],
    densityGPerMl: null,
    isNew: true,
  };

/** Another food on the same line, with the same amount. */
export const otherFood = (line: FormIngredient, food: FormFood) =>
  changeLine({ ...line, typed: undefined }, { food });

/** What still stands in "Another food instead" is taken, as the return key would. */
export function takeFood(
  line: FormIngredient,
  foods: FormFood[],
): FormIngredient {
  const name = line.typed?.trim();
  if (!name) return line;
  return otherFood(
    line,
    foodNamed(name.charAt(0).toUpperCase() + name.slice(1), foods),
  );
}

/** The sheet of a line was closed, with its button or beside it. The same form = nothing was changed. */
export function closeLine(
  form: RecipeForm,
  before: FormIngredient,
  foods: FormFood[],
): RecipeForm {
  const part = form.components.find(({ ingredients }) =>
    ingredients.some(({ key, typed }) => key === before.key && typed?.trim()),
  );
  const next = part
    ? changePart(form, part.id, (old) => ({
        ...old,
        ingredients: old.ingredients.map((line) =>
          line.key === before.key ? takeFood(line, foods) : line,
        ),
      }))
    : form;
  // Not while typing: "6" on the way to "600" is no amount.
  return stepsFollow(next, before);
}

/** Adds what was typed into the field below a part. "200 g" without a food adds nothing. */
export function addLine(
  part: FormPart,
  typed: ReturnType<typeof parseLine>,
  foods: FormFood[],
): FormPart {
  if (!typed.name) return part;
  return {
    ...part,
    typed: undefined,
    ingredients: [
      ...part.ingredients,
      formIngredient({ ...typed, food: foodNamed(typed.name, foods) }),
    ],
  };
}

/** "200 g" stands in the field for an ingredient: of what? */
export const questionIn = (typed: string) =>
  typed.trim() && !parseLine(typed).name ? "Which food?" : null;

export const addStep = (form: RecipeForm, text: string): RecipeForm => ({
  ...form,
  typed: undefined,
  steps: [
    ...form.steps,
    {
      key: crypto.randomUUID(),
      title: null,
      text: text.slice(0, 2000),
      minutes: minutesIn(text),
    },
  ],
});

/**
 * Before the form is saved or closed: whatever still stands in a field is taken in, as the return key would. Only what
 * questionIn() asks about stays where it is.
 */
export function takeTyped(form: RecipeForm, saved: FormFood[]): RecipeForm {
  let next = form;
  // One after the other: a new food typed twice is one food.
  const foods = () => foodsFor(saved, next);
  for (const { id, typed = "" } of form.components) {
    next = changePart(next, id, (part) => ({
      ...part,
      ingredients: part.ingredients.map((line) => takeFood(line, foods())),
    }));
    next = changePart(next, id, (part) =>
      addLine(part, parseLine(typed), foods()),
    );
  }
  const step = form.typed?.trim();
  return step ? addStep(next, step) : next;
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

/** What is still missing, in the words of the button that cannot be tapped yet; null = ready to save. What stands in a field counts. */
export function missingIn(form: RecipeForm) {
  if (!form.title.trim()) return "Add a title";
  if (
    !form.components.some(
      ({ ingredients, typed = "" }) =>
        ingredients.length > 0 || parseLine(typed).name,
    )
  )
    return "Add an ingredient";
  const isUnclear = form.components.some(({ typed = "" }) => questionIn(typed));
  return isUnclear ? "Which food?" : null;
}

/** What a part is called while nobody has named it: the pot like the dish, everything else "Side". The plates need a name. */
export const givenName = (form: RecipeForm, at: number) =>
  at === 0
    ? (form.shortTitle?.trim() || form.title.trim()).slice(0, 80).trim()
    : "Side";

/** A saved recipe in the editor. A name that nobody typed is none: it goes on following the title, and the role a side's name. */
export const forEditing = (recipe: RecipeForm): RecipeForm => ({
  ...recipe,
  components: recipe.components.map((part, i) =>
    part.name === givenName(recipe, i)
      ? { ...part, name: "", isAdded: i > 0 }
      : part,
  ),
});

/** What save_recipe() or save_import() gets. Call it only when missingIn() says null. */
export function toRecipe(form: RecipeForm): {
  recipe: RecipeInput;
  newFoods: ProductInput[];
} {
  const parts = form.components.filter((part) => part.ingredients.length > 0);
  const recipe = RecipeInput.parse({
    ...form,
    shortTitle: form.shortTitle?.trim() || null,
    components: parts.map((part, i) => {
      const ownName = part.name.trim();
      return {
        ...part,
        name: ownName || givenName(form, i),
        role: part.isAdded && ownName ? roleOf(ownName) : part.role,
        ingredients: part.ingredients.map((one) => {
          const {
            key: _key,
            question: _question,
            gramsPerUnit: _guess,
            food,
            ...line
          } = one;
          return {
            ...line,
            unit:
              line.grams === null && line.unit !== "pinch"
                ? "to_taste"
                : line.unit,
            preparation: line.preparation?.trim() || null,
            productId: food.id,
            amountOpen: isAmountOpen(one),
          };
        }),
      };
    }),
    steps: form.steps
      .filter((step) => step.text.trim())
      .map(({ key: _key, ...step }) => ({
        ...step,
        title: step.title?.trim() || null,
      })),
  });
  const newFoods = foodsFor([], { ...form, components: parts });
  return { recipe, newFoods: newFoods.map(newProduct) };
}
