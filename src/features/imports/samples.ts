// What the sample switch answers: one fixed draft per task. Made-up food, round numbers.
import type { LanguageModel } from "ai";
import type {
  Aisle,
  PrintedNutrient,
  RecipeDraft,
  RecipeIngredientDraft,
  StockDraft,
  StockItemDraft,
  Unit,
} from "../../domain/drafts.ts";
import type { TaskId } from "./ai/ai-task.ts";
import type { EatenOutDraft } from "./ai/estimate-meal.ts";
import type { ImportDraft } from "./ai/read-photos.ts";
import type { LinesDraft } from "./ai/recipe-lines.ts";
import type { LoadedPage } from "./ai/recipe-url.ts";
import type { Hit } from "./ai/search-recipes.ts";

const row = (
  originalText: string,
  name: string,
  quantity: number | null,
  unit: Unit,
  aisle: Aisle,
  over: Partial<RecipeIngredientDraft> = {},
): RecipeIngredientDraft => ({
  originalText,
  name,
  quantity,
  unit,
  aisle,
  state: "unspecified",
  gramsPerUnitEstimate: null,
  preparation: null,
  optional: false,
  unclear: false,
  ...over,
});

const CHICKEN = row(
  "1 1/2 lb chicken breast, sliced",
  "chicken breast",
  1.5,
  "lb",
  "meat_fish",
  { preparation: "sliced" },
);
const PEPPERS = row(
  "bell peppers, sliced",
  "red bell peppers",
  null,
  "to_taste",
  "produce",
  { preparation: "sliced" },
);
const ONION = row(
  "1 yellow onion, sliced",
  "yellow onion",
  1,
  "piece",
  "produce",
  { gramsPerUnitEstimate: 110, preparation: "sliced" },
);
const OIL = row("2 tbsp olive oil", "olive oil", 2, "tbsp", "spices_sauces");
const SEASONING = row(
  "1 tbsp fajita seasoning",
  "fajita seasoning",
  1,
  "tbsp",
  "spices_sauces",
  { gramsPerUnitEstimate: 8 },
);
const TORTILLAS = row(
  "8 flour tortillas",
  "flour tortillas",
  8,
  "piece",
  "bakery",
  { gramsPerUnitEstimate: 49 },
);
const FAJITA_STEPS = [
  {
    title: "Season the chicken",
    text: "Mix the chicken with the seasoning and half of the oil.",
  },
  {
    title: "Fry the vegetables",
    text: "Fry the peppers and the onion in the rest of the oil for 6 minutes. Take them out.",
  },
  {
    title: "Fry the chicken",
    text: "Fry the chicken for 8 minutes, until it is 165 °F inside. Add the vegetables.",
  },
  {
    title: "Warm the tortillas",
    text: "Warm the tortillas in a dry pan and fill them.",
  },
];
const FILLING = [CHICKEN, PEPPERS, ONION, OIL, SEASONING];

const FAJITAS: RecipeDraft = {
  title: "Chicken fajitas",
  shortTitle: "Fajitas",
  servings: 4,
  totalMinutes: 30,
  slots: ["dinner"],
  tags: ["quick"],
  components: [
    { name: "Filling", ingredients: FILLING, role: "protein" },
    { name: "Tortillas", ingredients: [TORTILLAS], role: "carb" },
  ],
  steps: FAJITA_STEPS.map((step) => ({ ...step, minutes: null })),
  printedPerServing: [],
  needsCheck: [],
};
const ALL_LINES = [...FILLING, TORTILLAS];
const FAJITA_LINES: LinesDraft = {
  shortTitle: FAJITAS.shortTitle,
  slots: FAJITAS.slots,
  stepTitles: FAJITA_STEPS.map((step) => step.title),
  components: FAJITAS.components.map((part) => ({
    ...part,
    ingredients: part.ingredients.map((one) => ({
      ...one,
      line: ALL_LINES.indexOf(one) + 1,
    })),
  })),
};
const FAJITA_DATA = {
  "@context": "https://schema.org",
  "@type": "Recipe",
  name: FAJITAS.title,
  recipeYield: "4 servings",
  totalTime: "PT30M",
  recipeIngredient: ALL_LINES.map((one) => one.originalText),
  recipeInstructions: FAJITA_STEPS.map((step) => ({
    "@type": "HowToStep",
    text: step.text,
  })),
  nutrition: { calories: "500 calories", proteinContent: "45 g" },
};

const CHILI: RecipeDraft = {
  title: "Turkey and white bean chili",
  shortTitle: "Turkey chili",
  servings: 3,
  totalMinutes: 35,
  slots: ["dinner"],
  tags: ["one pot"],
  components: [
    {
      name: "Chili",
      role: "mixed",
      ingredients: [
        row("500 g ground turkey", "ground turkey", 500, "g", "meat_fish"),
        row("1 can white beans", "canned white beans", 1, "can", "canned", {
          gramsPerUnitEstimate: 255,
          preparation: "rinsed",
        }),
        row(
          "1 can crushed tomatoes",
          "canned crushed tomatoes",
          1,
          "can",
          "canned",
          { gramsPerUnitEstimate: 400 },
        ),
        row("1 onion", "onion", 1, "piece", "produce", {
          gramsPerUnitEstimate: 110,
          preparation: "chopped",
        }),
        row("1 tbsp chili powder", "chili powder", 1, "tbsp", "spices_sauces", {
          gramsPerUnitEstimate: 8,
        }),
        row("salt", "salt", null, "to_taste", "spices_sauces"),
      ],
    },
  ],
  steps: [
    {
      title: "Brown the turkey",
      text: "Brown the turkey with the onion in a large pot.",
      minutes: 8,
    },
    {
      title: "Simmer",
      text: "Add everything else and simmer, until the turkey is 165 °F.",
      minutes: 20,
    },
  ],
  printedPerServing: [],
  needsCheck: [],
};

const cell = (
  nutrient: PrintedNutrient["nutrient"],
  amount: number,
  unit: PrintedNutrient["unit"],
  printed = `${amount} ${unit}`,
): PrintedNutrient => ({ nutrient, amount, unit, printed, qualifier: "exact" });

const LABEL: ImportDraft = {
  photos: [{ photo: 1, issues: [], kind: "nutrition_label" }],
  recipes: [],
  products: [
    {
      photoNumbers: [1],
      product: {
        name: "Natural skyr",
        brand: "Sample Dairy",
        aisle: "dairy_eggs",
        labelFormat: "us",
        basis: "per_serving",
        servingSize: 150,
        servingUnit: "g",
        servingText: "1 container",
        nutritionFor: "as_sold",
        nutrients: [
          cell("energy", 100, "kcal", "100"),
          cell("fat", 0, "g"),
          cell("saturated_fat", 0, "g"),
          cell("sodium", 60, "mg"),
          cell("carbs", 6, "g"),
          cell("fiber", 0, "g"),
          cell("sugars", 6, "g"),
          // Read wrongly on purpose: the cell says 16.
          cell("protein", 18, "g", "16 g"),
        ],
        otherColumn: { basis: "none", nutrients: [] },
        netAmount: 150,
        netUnit: "g",
        drainedAmount: null,
        piecesPerPack: null,
        barcode: null,
        needsCheck: ["netAmount"],
      },
    },
  ],
};

const seen = (
  name: string,
  over: Partial<StockItemDraft> = {},
): StockItemDraft => ({
  photoNumbers: [1],
  name,
  brand: null,
  packaged: true,
  aisle: "dairy_eggs",
  location: "fridge",
  count: null,
  countOf: "pack",
  level: "unknown",
  packSize: null,
  packUnit: "none",
  barcode: null,
  label: [],
  doubt: "none",
  ...over,
});
const FRIDGE: StockDraft = {
  items: [
    seen("whole milk", { level: "half" }),
    seen("eggs", { count: 10, countOf: "piece" }),
    seen("cheese", { doubt: "identity" }),
    seen("greek yogurt", { brand: "Sample Dairy", count: 2 }),
    seen("broccoli", { packaged: false, aisle: "produce" }),
    seen("chicken breast", {
      aisle: "meat_fish",
      count: 1,
      packSize: 1.5,
      packUnit: "lb",
    }),
  ],
  unusablePhotos: [],
};

const MEAL: EatenOutDraft = {
  items: [
    { name: "cheeseburger", count: 1, size: "not_said" },
    { name: "french fries", count: 1, size: "medium" },
  ],
};

export const SAMPLE_ANSWERS: Record<TaskId, unknown> = {
  "read-label": LABEL,
  "read-recipe": {
    photos: [{ photo: 1, issues: [], kind: "recipe_printed" }],
    products: [],
    recipes: [{ recipe: FAJITAS, photoNumbers: [1] }],
  } satisfies ImportDraft,
  "recipe-lines": FAJITA_LINES,
  "recipe-generate": CHILI,
  "stock-scan": FRIDGE,
  "meal-words": MEAL,
};

type SampleModel = Extract<LanguageModel, { specificationVersion: "v4" }>;
/** Goes through the same schema check and the same saving as a real answer. The wait makes the waiting screens visible. */
export const sampleModel = (task: TaskId, waitMs = 1200): SampleModel => ({
  specificationVersion: "v4",
  provider: "sample",
  modelId: "sample",
  supportedUrls: {},
  doGenerate: async () => {
    await new Promise((done) => setTimeout(done, waitMs));
    return {
      content: [{ type: "text", text: JSON.stringify(SAMPLE_ANSWERS[task]) }],
      finishReason: { unified: "stop", raw: undefined },
      usage: {
        inputTokens: {
          total: 0,
          noCache: 0,
          cacheRead: undefined,
          cacheWrite: undefined,
        },
        outputTokens: { total: 0, text: 0, reasoning: undefined },
      },
      warnings: [],
    };
  },
  doStream: () => Promise.reject(new Error("The samples do not stream")),
});

/** Nobody can own a name that ends in .test (RFC 2606), so no real recipe is ever hidden behind the sample. */
const SAMPLE_HOST = "recipe.test";
export const isSampleAddress = (url: string) =>
  URL.canParse(url) && `.${new URL(url).hostname}`.endsWith(`.${SAMPLE_HOST}`);

/** Every sample address shows the same recipe. "blocked." at the front = the site refuses us, "plain." = a page without recipe data. */
export async function samplePage(url: string): Promise<LoadedPage> {
  const host = new URL(url).hostname;
  if (host.startsWith("blocked.")) return { ok: false, code: "blocked" };
  return {
    ok: true,
    html: host.startsWith("plain.")
      ? `<h1>${FAJITAS.title}</h1>${ALL_LINES.map((one) => `<li>${one.originalText}</li>`).join("")}${FAJITA_STEPS.map((step) => `<p>${step.text}</p>`).join("")}`
      : `<script type="application/ld+json">${JSON.stringify(FAJITA_DATA)}</script>`,
  };
}

export const SAMPLE_HITS: Hit[] = [
  {
    title: "Chicken fajitas",
    url: "https://recipe.test/chicken-fajitas",
    site: "recipe.test",
  },
  {
    title: "Sheet pan chicken fajitas",
    url: "https://kitchen.recipe.test/sheet-pan-fajitas",
    site: "kitchen.recipe.test",
  },
  {
    title: "Fajitas on the grill",
    url: "https://grill.recipe.test/fajitas",
    site: "grill.recipe.test",
  },
];
