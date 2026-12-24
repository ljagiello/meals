/**
 * Canonical shapes for product, recipe and stock (what is at home) entry. Zod 4.6.
 *
 * Two layers, on purpose:
 *
 *   *Draft  what the AI fills from photos: values AS PRINTED, never converted. This is the model-facing schema.
 *   *Input  what the review screen edits and the server saves: per 100 g and grams. Manual entry starts here.
 *
 *   photo -> AI -> ProductDraft -> labelToPer100g() (normalize.ts, plain code) -> review -> ProductInput -> save
 *
 * Rules for the Draft schemas, so that every provider accepts them as a strict output schema:
 *  - every key is required; "not on the label" is null or a missing array row, never a guess
 *  - no min/max/int/regex/transform/refine/.meta(): numeric limits are rejected by Anthropic structured outputs
 *    https://platform.claude.com/docs/en/build-with-claude/structured-outputs/schema-rules
 *  - at most 16 nullable fields per REQUEST (limit on Claude 5.5 and earlier). The import sends both drafts in one
 *    envelope, so the sum counts; it is 16 now. src/features/imports/ai/schemas.test.ts asserts it. StockDraft goes in its own request
 *  - an array item never ENDS with long free text; models later than Claude 5.5 can then stop after one item
 *    https://platform.claude.com/docs/en/build-with-claude/structured-outputs/later-models
 */
import { z } from "zod";

// ---------------------------------------------------------------------------------------------------------------------
// Shared vocabulary (the same strings are CHECK constraints in schema.sql)
// ---------------------------------------------------------------------------------------------------------------------

export const AISLES = [
  "produce",
  "meat_fish",
  "dairy_eggs",
  "bakery",
  "dry_goods",
  "canned",
  "frozen",
  "spices_sauces",
  "snacks",
  "drinks",
  "other",
] as const;
export const Aisle = z.enum(AISLES);
export type Aisle = z.infer<typeof Aisle>;

/** cup = 240 ml, tbsp = 15 ml, tsp = 5 ml, fl_oz = 30 ml (US label definitions). glass = Polish "szklanka", 250 ml. */
export const UNITS = [
  "g",
  "kg",
  "oz",
  "lb",
  "ml",
  "l",
  "tsp",
  "tbsp",
  "fl_oz",
  "cup",
  "glass",
  "piece",
  "slice",
  "clove",
  "can",
  "pack",
  "scoop",
  "bunch",
  "handful",
  "pinch",
  "to_taste",
] as const;
export const Unit = z.enum(UNITS);
export type Unit = z.infer<typeof Unit>;

export const SLOTS = ["breakfast", "lunch", "dinner"] as const;
export const Slot = z.enum(SLOTS);
export type Slot = z.infer<typeof Slot>;

export const COMPONENT_ROLES = [
  "protein",
  "carb",
  "veg",
  "sauce",
  "mixed",
] as const;
export const ComponentRole = z.enum(COMPONENT_ROLES);
export type ComponentRole = z.infer<typeof ComponentRole>;

export const NUTRIENTS = [
  "energy",
  "protein",
  "carbs",
  "fat",
  "saturated_fat",
  "sugars",
  "fiber",
  "sodium",
  "salt",
] as const;
export const Nutrient = z.enum(NUTRIENTS);
export type Nutrient = z.infer<typeof Nutrient>;

/** One printed row of a nutrition table. A nutrient that is not printed has no row. */
export const PrintedNutrient = z.object({
  nutrient: Nutrient.describe(
    "carbs = 'Total Carbohydrate' or 'Carbohydrate / Weglowodany'. If energy is printed in kJ and in kcal, return two energy rows.",
  ),
  amount: z
    .number()
    .nullable()
    .describe(
      "The number exactly as printed. null if the row is there but cannot be read.",
    ),
  unit: z.enum(["kcal", "kJ", "g", "mg"]),
  printed: z
    .string()
    .describe(
      "The cell exactly as printed, with its unit: '<0,5 g', '1046 kJ'. Empty if it cannot be read.",
    ),
  qualifier: z
    .enum(["exact", "less_than"])
    .describe("less_than for '<1 g', 'less than 5 mg', '<0,5 g'."),
});
export type PrintedNutrient = z.infer<typeof PrintedNutrient>;

// ---------------------------------------------------------------------------------------------------------------------
// (a) Product
// ---------------------------------------------------------------------------------------------------------------------

/** Field names the model may flag, so the review form can highlight the exact input. */
export const ProductDraftField = z.enum([
  "name",
  "brand",
  "basis",
  "servingSize",
  "servingText",
  "netAmount",
  "drainedAmount",
  "piecesPerPack",
  "barcode",
  ...NUTRIENTS,
]);
export type ProductDraftField = z.infer<typeof ProductDraftField>;

export const ProductDraft = z.object({
  name: z
    .string()
    .describe(
      "Short English product name without the brand, e.g. 'Greek yogurt 2%'.",
    ),
  brand: z.string().nullable(),
  aisle: Aisle,

  labelFormat: z
    .enum(["us", "eu", "none"])
    .describe(
      "us = 'Nutrition Facts' panel (US, Canada). eu = EU, UK or Polish table ('Wartosc odzywcza'). none = no nutrition table visible.",
    ),
  basis: z
    .enum(["per_100g", "per_100ml", "per_serving"])
    .describe(
      "Which printed column `nutrients` was read from. If a per 100 g or per 100 ml column exists, always read that one.",
    ),
  servingSize: z
    .number()
    .nullable()
    .describe("Metric serving size as printed: 55 for '2/3 cup (55 g)'."),
  servingUnit: z.enum(["g", "ml", "none"]),
  servingText: z
    .string()
    .nullable()
    .describe("Household measure as printed: '2/3 cup', '1 slice', '1 scoop'."),
  nutritionFor: z
    .enum(["as_sold", "drained", "as_prepared"])
    .describe(
      "drained if the table says it refers to the drained product; as_prepared if it refers to the cooked or mixed product.",
    ),
  nutrients: z.array(PrintedNutrient),
  otherColumn: z
    .object({
      basis: z.enum(["none", "per_100g", "per_100ml", "per_serving"]),
      nutrients: z.array(PrintedNutrient),
    })
    .describe(
      "A second printed column, copied the same way. Code uses it only to cross-check. basis 'none' and no rows if there is one column.",
    ),

  netAmount: z
    .number()
    .nullable()
    .describe(
      "Net weight or volume of the whole package as printed: 1.5 with netUnit kg for '1.5 kg'.",
    ),
  netUnit: z.enum(["g", "kg", "oz", "lb", "ml", "l", "fl_oz", "none"]),
  drainedAmount: z
    .number()
    .nullable()
    .describe("Drained weight ('masa netto po odcieku') in netUnit."),
  piecesPerPack: z
    .number()
    .nullable()
    .describe("10 for a box of 10 eggs. null if not printed."),
  barcode: z
    .string()
    .nullable()
    .describe("Digits under the barcode, only if all are legible."),

  needsCheck: z
    .array(ProductDraftField)
    .describe(
      "Fields that were hard to read or ambiguous. Empty if all were clear.",
    ),
});
export type ProductDraft = z.infer<typeof ProductDraft>;

/**
 * Canonical nutrition, always per 100 g of the product in the state it is weighed for a recipe (usually raw or as sold).
 *  - carbsG excludes fiber (EU convention). US labels: total carbohydrate minus fiber.
 *  - sodiumMg is stored; salt is shown as sodium x 2.5.
 *  - ml labels are converted once with densityGPerMl.
 */
export const Per100g = z.object({
  kcal: z.number().min(0).max(950),
  proteinG: z.number().min(0).max(100),
  carbsG: z.number().min(0).max(100),
  fatG: z.number().min(0).max(100),
  fiberG: z.number().min(0).max(100).nullable(),
  satFatG: z.number().min(0).max(100).nullable(),
  sugarsG: z.number().min(0).max(100).nullable(),
  sodiumMg: z.number().min(0).max(40000).nullable(),
});
export type Per100g = z.infer<typeof Per100g>;

/**
 * Where a product's macros come from, weakest first. A new source replaces the current one if it is at least as strong;
 * a weaker one only if the user says so. Always shown next to the macros. There is no "AI guess".
 *   missing      nothing reliable yet: the app asks for one label photo
 *   generic      generic food (USDA): broccoli, eggs, chicken breast
 *   database     branded food found by name or barcode
 *   label        read from the pack and reviewed;  manual: typed by the user;  negligible: water, salt, spices (all zero)
 */
export const NUTRITION_SOURCES = [
  "missing",
  "generic",
  "database",
  "label",
  "manual",
  "negligible",
] as const;
export const NutritionSource = z.enum(NUTRITION_SOURCES);
export type NutritionSource = z.infer<typeof NutritionSource>;
export const SOURCE_STRENGTH: Record<NutritionSource, number> = {
  missing: 0,
  generic: 1,
  database: 2,
  label: 3,
  manual: 3,
  negligible: 3,
};

/** What a product mainly is. Used for variety, for "no fish for the next few days", and set by code from the name; editable. */
export const FOOD_GROUPS = [
  "poultry",
  "beef",
  "pork",
  "other_meat",
  "fish",
  "seafood",
  "eggs",
  "dairy",
  "legumes",
  "soy",
  "grain",
  "vegetable",
  "fruit",
  "other",
] as const;
export const FoodGroup = z.enum(FOOD_GROUPS);
export type FoodGroup = z.infer<typeof FoodGroup>;

export const LOCATIONS = ["fridge", "freezer", "cupboard"] as const;
export const Location = z.enum(LOCATIONS);
export type Location = z.infer<typeof Location>;

/** "1 egg = 50 g", "1 cup = 185 g". Beats density when both exist. */
/** Units a saved measure may have. Weight units need none. */
export const MeasureUnit = Unit.exclude([
  "g",
  "kg",
  "oz",
  "lb",
  "l",
  "pinch",
  "to_taste",
]);
export const Measure = z.object({
  unit: MeasureUnit,
  grams: z.number().positive().max(10000),
  source: z.enum(["label", "reference", "measured", "estimate"]),
});
export type Measure = z.infer<typeof Measure>;

/** Weights as the columns take them: numeric(8,1), (7,1) and (6,1). Anything below 0.1 g would be rounded to nothing. */
const PackG = z.number().min(0.1).max(9_999_999.9);
const PieceG = z.number().min(0.1).max(999_999.9);
const BoosterG = z.number().min(0.1).max(99_999.9);

export const ProductInput = z
  .object({
    /** Made by the client, so that saving twice is harmless. */
    id: z.uuid(),
    name: z.string().trim().min(1).max(120),
    brand: z.string().trim().max(80).nullable(),
    aisle: Aisle,
    foodGroup: FoodGroup,
    nutritionSource: NutritionSource,
    /** Which entry the macros were copied from: "fdc:171077". null for label, manual and missing. */
    nutritionRef: z.string().max(60).nullable(),
    /** null only when nutritionSource is "missing": the product still works in recipes and shopping lists. */
    per100g: Per100g.nullable(),
    /** Set when anything on the label is per ml, or when volume units should convert. */
    densityGPerMl: z.number().min(0.2).max(2).nullable(),
    /** Cooked grams per raw gram: chicken breast 0.75, dry rice 2.7. null = treated as 1 and shown as an estimate. */
    cookYield: z.number().min(0.2).max(5).nullable(),
    /** Edible or drained share of what you buy: 0.6 for a can of beans, 0.65 for bananas with peel. */
    usableFraction: z.number().gt(0).max(1),
    packG: PackG.nullable(),
    /** One usual portion (the label's serving, or typed). Only for "protein per portion" beside "per 100 g"; never used in a calculation. */
    portionG: PieceG.nullable(),
    /** Set for things served whole (egg 50, tortilla 60): portions are then whole pieces. */
    pieceG: PieceG.nullable(),
    /** One booster serving in grams. Set = offered when someone is short of protein. */
    boosterG: BoosterG.nullable(),
    /** Protein powder and the like: never suggested to an eater in floor mode. */
    isSupplement: z.boolean(),
    importId: z.uuid().nullable(),
    measures: z.array(Measure),
    /** "Always keep": set by the household only. Shows up as missing when it runs out, even if no planned meal needs it. */
    isStaple: z.boolean(),
    /** Tap water: in recipes, never on a list. */
    neverBuy: z.boolean(),
    /** Where it is put away after shopping. */
    location: Location,
    barcode: z
      .string()
      .regex(/^\d{8,14}$/)
      .nullable(),
    photoId: z.uuid().nullable(),
    /** The label as read, kept so a conversion can be redone or audited. null for manual entry. */
    labelAsPrinted: ProductDraft.nullable(),
  })
  .refine((p) => (p.per100g === null) === (p.nutritionSource === "missing"), {
    path: ["per100g"],
    message:
      "Nutrition is required unless the product is marked as missing nutrition",
  });
export type ProductInput = z.infer<typeof ProductInput>;

// ---------------------------------------------------------------------------------------------------------------------
// (b) Recipe
// ---------------------------------------------------------------------------------------------------------------------

export const RecipeIngredientDraft = z.object({
  originalText: z
    .string()
    .describe(
      "The ingredient line exactly as printed, in its original language.",
    ),
  name: z
    .string()
    .describe(
      "Plain English shopping name without amount or preparation: 'chicken breast', 'basmati rice'.",
    ),
  quantity: z
    .number()
    .nullable()
    .describe(
      "As printed; 0.5 for '1/2'. For a range use the lower number. null if no amount is given.",
    ),
  unit: Unit.describe(
    "Use 'piece' for bare counts ('2 onions') and 'to_taste' if no amount is given.",
  ),
  aisle: Aisle,
  state: z
    .enum(["raw", "cooked", "drained", "unspecified"])
    .describe("Only what the recipe says: 'cooked' for '200 g cooked rice'."),
  gramsPerUnitEstimate: z
    .number()
    .nullable()
    .describe(
      "Typical weight in grams of ONE unit when unit is a volume or a count (1 medium onion = 110). null for weight units. Shown to the user as an estimate.",
    ),
  preparation: z
    .string()
    .nullable()
    .describe("'diced', 'finely chopped'. null if none."),
  optional: z.boolean(),
  unclear: z
    .boolean()
    .describe("true if any part of this line was hard to read."),
});
export type RecipeIngredientDraft = z.infer<typeof RecipeIngredientDraft>;

export const RecipeDraft = z.object({
  title: z.string().describe("English title."),
  shortTitle: z
    .string()
    .describe(
      "The dish in two or three words, at most 40 characters: 'Lemon chicken'.",
    ),
  servings: z
    .number()
    .nullable()
    .describe("As printed; the lower number for a range. null if not printed."),
  totalMinutes: z.number().nullable(),
  slots: z.array(Slot).describe("Meals this suits. Usually one or two."),
  tags: z.array(z.string()).describe("At most 5 short lowercase English tags."),
  components: z
    .array(
      z.object({
        name: z
          .string()
          .describe(
            "'Chicken', 'Rice', 'Salad'. For a one-pot dish use the dish name.",
          ),
        ingredients: z.array(RecipeIngredientDraft),
        role: ComponentRole.describe(
          "mixed for one-pot dishes, casseroles, soups and sandwiches.",
        ),
      }),
    )
    .describe(
      "Parts that are put on the plate separately, so people can take different amounts of each. One component for stews, soups, bakes and anything mixed in one pan. A sauce or salad served on the side is its own component. Never more than 5.",
    ),
  steps: z.array(
    z.object({
      title: z
        .string()
        .describe("Two to four words that name the step: 'Cook the rice'."),
      text: z.string(),
      minutes: z
        .number()
        .nullable()
        .describe(
          "Waiting or cooking time that needs a timer. null if the step has none.",
        ),
    }),
  ),
  printedPerServing: z
    .array(PrintedNutrient)
    .describe(
      "Nutrition per serving if the recipe prints it. Used only as a cross-check. Else empty.",
    ),
  needsCheck: z
    .array(z.string())
    .describe(
      "What else was cut off, blurry or ambiguous (title, servings, steps), in a few words each. Empty if all was clear.",
    ),
});
export type RecipeDraft = z.infer<typeof RecipeDraft>;

export const RecipeIngredientInput = z.object({
  /** Always set. An unmatched ingredient creates a product with nutritionSource "missing", so review never blocks. */
  productId: z.uuid(),
  /** Grams of the product in its own state (raw rice, drained beans). null only for 'to_taste'. */
  grams: z.number().positive().max(20000).nullable(),
  /** What the cook reads: "2 tbsp". */
  quantity: z.number().positive().nullable(),
  unit: Unit,
  gramsSource: z.enum(["exact", "measure", "density", "estimate"]),
  preparation: z.string().trim().max(120).nullable(),
  optional: z.boolean(),
  /** Nobody has said how much yet: the recipe goes on asking. Only without grams. */
  amountOpen: z.boolean().optional(),
});
export type RecipeIngredientInput = z.infer<typeof RecipeIngredientInput>;

/** One step fills one screen while cooking. */
export const RecipeStep = z.object({
  /** "Cook the rice". null for recipes that came without step titles. */
  title: z.string().trim().min(1).max(60).nullable(),
  text: z.string().trim().min(1).max(2000),
  /** Set = the step has a timer. */
  minutes: z.number().positive().max(1440).nullable(),
});
export type RecipeStep = z.infer<typeof RecipeStep>;

export const RecipeInput = z
  .object({
    /** Made by the client for a new recipe, the existing one when editing. */
    id: z.uuid(),
    title: z.string().trim().min(1).max(160),
    /** For rows that show few words: "Lemon chicken". null = the title is short enough. */
    shortTitle: z.string().trim().min(1).max(40).nullable(),
    servings: z.number().positive().max(50),
    totalMinutes: z.number().int().positive().max(2880).nullable(),
    slots: z.array(Slot).min(1),
    tags: z.array(z.string().trim().min(1).max(30)).max(10),
    components: z
      .array(
        z.object({
          /** The existing id when editing, a new one from the client for a new part. It keeps planned meals linked to the right part. */
          id: z.uuid(),
          name: z.string().trim().min(1).max(80),
          role: ComponentRole,
          /** Weighed after cooking. null = estimated from each ingredient's cookYield. */
          cookedWeightG: z.number().positive().max(50000).nullable(),
          ingredients: z.array(RecipeIngredientInput).min(1),
        }),
      )
      .min(1)
      .max(5),
    steps: z.array(RecipeStep),
    /** Set by code, never by the model: the app knows how the recipe came in. */
    sourceType: z.enum(["manual", "link", "search", "photo", "text", "ai"]),
    sourceUrl: z.url().nullable(),
    sourceSite: z.string().max(120).nullable(),
    /** The source's own nutrition per serving (RecipeDraft.printedPerServing). Shown for comparison, never used in a calculation. */
    statedPerServing: z.array(PrintedNutrient),
    photoId: z.uuid().nullable(),
    importId: z.uuid().nullable(),
  })
  .refine((r) => r.sourceType !== "ai" || r.sourceUrl === null, {
    path: ["sourceUrl"],
    message: "A recipe written by AI has no source link",
  })
  .refine(
    (r) => !["link", "search"].includes(r.sourceType) || r.sourceUrl !== null,
    { path: ["sourceUrl"], message: "Link is missing" },
  );
export type RecipeInput = z.infer<typeof RecipeInput>;

// ---------------------------------------------------------------------------------------------------------------------
// (c) Stock: photos of ingredients -> what is at home. One batch, many items. Its own request, never in the envelope above.
// ---------------------------------------------------------------------------------------------------------------------

/** The label part of ProductDraft, for a batch that mixes shelf photos and label photos. labelToPer100g() accepts it as it is. */
export const LabelDraft = ProductDraft.pick({
  labelFormat: true,
  basis: true,
  servingSize: true,
  servingUnit: true,
  servingText: true,
  nutritionFor: true,
  nutrients: true,
  otherColumn: true,
});
export type LabelDraft = z.infer<typeof LabelDraft>;

export const StockItemDraft = z.object({
  photoNumbers: z
    .array(z.number())
    .describe(
      "The photo that shows this item, plus the photo of its nutrition label if there is one. If another photo shows the same item, list it again as its own item; the app merges repeats.",
    ),
  name: z
    .string()
    .describe(
      "Plain English product name without the brand: 'whole milk', 'broccoli', 'chicken thighs'.",
    ),
  brand: z
    .string()
    .nullable()
    .describe(
      "As printed, store brands included ('365', 'Kirkland Signature'). null if not visible or loose food.",
    ),
  packaged: z
    .boolean()
    .describe("false for loose food: fruit, vegetables, eggs without a box."),
  aisle: Aisle,
  location: z
    .enum([...LOCATIONS, "unknown"])
    .describe("Only if the photo shows it."),
  count: z
    .number()
    .nullable()
    .describe(
      "How many whole packs or loose pieces you can actually count. null if you cannot. Never a weight.",
    ),
  countOf: z.enum(["pack", "piece"]),
  level: z
    .enum(["full", "half", "low", "unknown"])
    .describe(
      "How full the opened or see-through pack looks: full, about half, nearly empty. unknown if closed and opaque, or loose food.",
    ),
  packSize: z
    .number()
    .nullable()
    .describe(
      "Net weight or volume of ONE pack, only if printed and readable.",
    ),
  packUnit: z.enum(["g", "kg", "oz", "lb", "ml", "l", "fl_oz", "none"]),
  barcode: z.string().nullable().describe("Digits, only if all are legible."),
  label: z
    .array(LabelDraft)
    .describe(
      "The nutrition table of this item if any photo shows it: one entry. Otherwise empty. Never fill it from memory.",
    ),
  /** same_item_twice is set by the merge in code, never by the model, so the description does not mention it. */
  doubt: z
    .enum(["none", "identity", "amount", "same_item_twice"])
    .describe(
      "none if you are sure. identity: partly hidden or could be something else. amount: sure what, not how much.",
    ),
});
export type StockItemDraft = z.infer<typeof StockItemDraft>;

export const StockDraft = z.object({
  items: z.array(StockItemDraft),
  unusablePhotos: z
    .array(z.number())
    .describe("Numbers of photos too dark or blurred to use."),
});
export type StockDraft = z.infer<typeof StockDraft>;

/**
 * An amount at home. Exactly one form; null fields are "not known in this form". All empty = "it is there": saved as one usual pack, a guess.
 * Grams are worked out when read (packG, pieceG), never invented.
 */
export const StockAmount = z
  .object({
    amount: z.number().min(0).max(100000).nullable(), // 2 (packs), 6 (pieces), 850 (g), 0 = used up. No amount and no level = it is there
    unit: z.enum(["g", "piece", "pack"]).nullable(),
    level: z.enum(["full", "half", "low"]).nullable(), // one opened pack
    packG: PackG.nullable(), // size of this pack, if it differs from the product's usual one
    isRough: z.boolean(),
  })
  .refine(
    (a) =>
      (a.amount === null) === (a.unit === null) &&
      !(a.amount !== null && a.level !== null),
    { message: "Use an amount or a level, not both" },
  );
export type StockAmount = z.infer<typeof StockAmount>;

/** One row of the review list: the draft after code matched it (alias, barcode, name) and looked up macros. */
export const StockReviewItem = z.object({
  draft: StockItemDraft,
  match: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("existing"),
      productId: z.uuid(),
      name: z.string(),
      how: z.enum(["alias", "barcode", "name"]),
    }),
    z.object({ kind: z.literal("new"), product: ProductInput }),
  ]),
  /** Foods of this household it could be, best first. Never chosen without a tap. */
  alternatives: z.array(z.object({ id: z.uuid(), name: z.string() })),
  /** What the row shows. "known" = reused from the matched product. */
  nutrition: z.object({
    from: z.enum(["known", "label", "database", "generic", "missing"]),
    refName: z.string().nullable(),
    per100g: Per100g.nullable(),
  }),
  location: Location,
  /** What the photo seems to show ("2 cans?"). Never saved unless someone taps it: then it moves to amount. */
  suggested: StockAmount.nullable(),
  /** What will be saved. Starts empty = "it is there". */
  amount: StockAmount,
  /** Saved as "look first": a new product from a photo with more than 5 items. */
  needsCheck: z.boolean(),
  /** The "always keep" switch on the row. Starts with the matched product's value, false for a new one. Only a person changes it. */
  isStaple: z.boolean(),
  /** Highlighted and not ticked until someone looks at it: doubt about what it is, or a similar food is at home already. */
  needsLook: z.boolean(),
  include: z.boolean(),
});
export type StockReviewItem = z.infer<typeof StockReviewItem>;

/** What is saved. A scan says what is there, with an amount only if a person confirmed one, and leaves everything it did not see alone. */
export const StockItemInput = z.object({
  productId: z.uuid(),
  location: Location,
  amount: StockAmount,
  needsCheck: z.boolean(),
  /** null = leave as it is */ isStaple: z.boolean().nullable(),
});
export type StockItemInput = z.infer<typeof StockItemInput>;

/** Better macros for a product that exists already. Applied only if the source is at least as strong as the current one. */
export const NutritionUpdate = z.object({
  productId: z.uuid(),
  source: NutritionSource.exclude(["missing"]),
  per100g: Per100g,
  ref: z.string().max(60).nullable(),
  labelAsPrinted: LabelDraft.nullable(),
});
export type NutritionUpdate = z.infer<typeof NutritionUpdate>;

/** Everything one review saves, in one transaction. importJson() in rpc.ts turns it into the argument of save_import(). */
export const SaveImportInput = z.object({
  products: z.array(ProductInput),
  nutrition: z.array(NutritionUpdate),
  aliases: z.array(
    z.object({ alias: z.string().trim().min(1).max(120), productId: z.uuid() }),
  ),
  recipes: z.array(RecipeInput),
  stock: z.array(StockItemInput),
});
export type SaveImportInput = z.infer<typeof SaveImportInput>;
