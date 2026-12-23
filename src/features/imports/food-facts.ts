// What code can say about a food from its name alone: aisle, kind of food, where it is kept. Only used for new foods; all of it can be changed.
import type {
  Aisle,
  FoodGroup,
  Location,
  Measure,
  Per100g,
  ProductInput,
} from "../../domain/drafts.ts";

/** Checked from top to bottom: "chicken broth" is a can before it is poultry. */
const KINDS: [RegExp, Aisle, FoodGroup][] = [
  [/\b(broth|stock|bouillon)\b/, "canned", "other"],
  [/\b(coconut milk|coconut cream)\b/, "canned", "other"],
  [/\b(oat|almond|soy|rice) milk\b/, "drinks", "other"],
  [/\b(peanut|almond|nut) butter\b/, "dry_goods", "legumes"],
  [
    /\b(sauce|vinegar|mustard|ketchup|mayonnaise|salsa|pesto|dressing|honey|syrup|jam|olives?|capers|pickles?)\b/,
    "spices_sauces",
    "other",
  ],
  [
    /\b(bell peppers?|sweet peppers?|chil[il]s?|jalapeños?|jalapenos?)\b/,
    "produce",
    "vegetable",
  ],
  [
    /\b(oil|salt|pepper(?:corns?)?|cumin|paprika|cinnamon|oregano|thyme|turmeric|curry (?:powder|paste)|spice|seasoning|bay lea(?:f|ves)|nutmeg|chil[il] (?:powder|flakes)|vanilla|garlic powder|onion powder)\b(?!s)/,
    "spices_sauces",
    "other",
  ],
  [/\b(chicken|turkey|duck)\b/, "meat_fish", "poultry"],
  [/\b(beef|steak|veal)\b/, "meat_fish", "beef"],
  [/\b(pork|ham|bacon|prosciutto)\b/, "meat_fish", "pork"],
  [/\b(lamb|sausages?|salami)\b/, "meat_fish", "other_meat"],
  [/\b(canned|can of) (?:tuna|salmon|sardines?)\b/, "canned", "fish"],
  [
    /\b(salmon|tuna|cod|tilapia|trout|halibut|fish|sardines?|anchov(?:y|ies))\b/,
    "meat_fish",
    "fish",
  ],
  [/\b(shrimps?|prawns?|mussels?|crab|scallops?)\b/, "meat_fish", "seafood"],
  [/\beggs?\b/, "dairy_eggs", "eggs"],
  [
    /\b(milk|yogurt|yoghurt|skyr|cheese|cheddar|mozzarella|parmesan|feta|ricotta|butter|cream|kefir)\b/,
    "dairy_eggs",
    "dairy",
  ],
  [/\b(tofu|tempeh|edamame)\b/, "produce", "soy"],
  [/\bgreen beans?\b/, "produce", "vegetable"],
  [/\b(beans?|chickpeas?|kidney beans?)\b/, "canned", "legumes"],
  [/\blentils?\b/, "dry_goods", "legumes"],
  [
    /\b(bread|tortillas?|buns?|bagels?|pita|rolls?|naan|baguette)\b/,
    "bakery",
    "grain",
  ],
  [
    /\b(rice|pasta|spaghetti|penne|noodles?|oats?|oatmeal|quinoa|couscous|bulgur|flour|barley|breadcrumbs|cereal|granola)\b/,
    "dry_goods",
    "grain",
  ],
  [
    /\b(sugar|baking (?:powder|soda)|yeast|cornstarch|cocoa|nuts?|walnuts?|almonds?|cashews?|pecans?|seeds?|raisins)\b/,
    "dry_goods",
    "other",
  ],
  [
    /\b(tomato paste|canned tomatoes|crushed tomatoes)\b/,
    "canned",
    "vegetable",
  ],
  [
    /\b(apples?|bananas?|lemons?|limes?|oranges?|\w*berr(?:y|ies)|grapes?|mango(?:es)?|avocados?|pears?|peach(?:es)?|pineapples?)\b/,
    "produce",
    "fruit",
  ],
  [
    /\b(onions?|scallions?|shallots?|garlic|ginger|carrots?|potato(?:es)?|tomato(?:es)?|cucumbers?|zucchinis?|broccoli|cauliflower|spinach|kale|lettuce|romaine|cabbage|celery|mushrooms?|corn|peas|asparagus|eggplants?|squash|pumpkin|beets?|leeks?|radish(?:es)?|parsley|cilantro|basil|dill|mint|chives|herbs?)\b/,
    "produce",
    "vegetable",
  ],
  [/\b(water|juice|coffee|tea|soda|wine|beer)\b/, "drinks", "other"],
];

const kindOf = (name: string) =>
  KINDS.find(([words]) => words.test(name.toLowerCase()));

export const aisleOf = (name: string): Aisle => kindOf(name)?.[1] ?? "other";
export const foodGroupOf = (name: string): FoodGroup =>
  kindOf(name)?.[2] ?? "other";

const NOT_IN_THE_FRIDGE =
  /\b(potato(?:es)?|onions?|garlic|bananas?|avocados?|shallots?|squash|pumpkin)\b/;
/** Where it is put away after shopping. */
export function placeOf(name: string, aisle: Aisle): Location {
  if (aisle === "frozen") return "freezer";
  if (aisle === "meat_fish" || aisle === "dairy_eggs") return "fridge";
  if (aisle === "produce")
    return NOT_IN_THE_FRIDGE.test(name.toLowerCase()) ? "cupboard" : "fridge";
  return "cupboard";
}

/** A generic food of reference_foods. */
export type GenericFood = {
  fdcId: number;
  per100g: Per100g;
  measures: Measure[];
};

/** Water, salt and dried spices: so little of it, or so little in it, that zero is the honest number. */
const NOTHING_IN_IT =
  /^(?:(?:tap|hot|cold|warm|boiling|sea|kosher|table|flaky|ground|dried|black|white|smoked|sweet|hot) )*(?:water|salt|pepper|peppercorns?|salt and pepper|cumin|paprika|cinnamon|oregano|thyme|turmeric|nutmeg|bay lea(?:f|ves)|chil[il] (?:powder|flakes)|garlic powder|onion powder|italian seasoning)$/;
const ZERO: Per100g = {
  kcal: 0,
  proteinG: 0,
  carbsG: 0,
  fatG: 0,
  fiberG: 0,
  satFatG: 0,
  sugarsG: 0,
  sodiumMg: null,
};

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** A food that Save will create. Without `generic` or `nutrition` it simply has no numbers yet. */
export function newFood(food: {
  id: string;
  name: string;
  brand?: string | null;
  aisle?: Aisle;
  location?: Location;
  generic?: GenericFood | null;
  nutrition?: {
    source: "label" | "database" | "manual" | "negligible";
    ref: string | null;
    per100g: Per100g;
  } | null;
  packG?: number | null;
  portionG?: number | null;
  barcode?: string | null;
  labelAsPrinted?: ProductInput["labelAsPrinted"];
}): ProductInput {
  const name = capital(food.name.trim()).slice(0, 120) || "Food";
  const guessed = aisleOf(name);
  const aisle = food.aisle && food.aisle !== "other" ? food.aisle : guessed;
  const generic = food.generic ?? null;
  const from =
    food.nutrition ??
    (NOTHING_IN_IT.test(name.toLowerCase())
      ? { source: "negligible" as const, ref: null, per100g: ZERO }
      : generic && {
          source: "generic" as const,
          ref: `fdc:${generic.fdcId}`,
          per100g: generic.per100g,
        });
  const measures = generic?.measures ?? [];
  return {
    id: food.id,
    name,
    brand: food.brand?.trim().slice(0, 80) || null,
    aisle,
    foodGroup: foodGroupOf(name),
    nutritionSource: from ? from.source : "missing",
    nutritionRef: from ? from.ref : null,
    per100g: from ? from.per100g : null,
    densityGPerMl: null,
    cookYield: null,
    usableFraction: 1,
    packG: food.packG ?? null,
    portionG: food.portionG ?? null,
    pieceG: null,
    boosterG: null,
    isSupplement: false,
    importId: null,
    measures,
    isStaple: false,
    neverBuy: /^(tap |hot |cold |warm |boiling )*water$/i.test(name),
    location: food.location ?? placeOf(name, aisle),
    barcode: food.barcode ?? null,
    photoId: null,
    labelAsPrinted: food.labelAsPrinted ?? null,
  };
}
