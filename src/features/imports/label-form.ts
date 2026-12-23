// The review of a label: the numbers as printed, which of them deserve a look, and what Save makes of them. Pure.
import {
  type Measure,
  MeasureUnit,
  type Nutrient,
  Per100g,
  type PrintedNutrient,
  type ProductDraft,
  type ProductDraftField,
  type SaveImportInput,
} from "@/domain/drafts";
import { labelToPer100g, toGrams } from "@/domain/normalize";
import { barcodeToSave } from "./ai/barcodes";
import { parseIngredientLine } from "./ai/ingredient-line";
import { markedFields } from "./ai/label-checks";
import { aliasKey, scannedName } from "./alias";
import { newFood } from "./food-facts";
import type { LabelReview } from "./stored-draft";

export type LabelForm = LabelReview & {
  /** Still to be looked at. Changing or confirming a field takes it out. */
  toCheck: ProductDraftField[];
};

export const labelForm = (review: LabelReview): LabelForm => ({
  ...review,
  toCheck: markedFields(review.product).filter(
    // The review does not show these two, so nobody could answer.
    (field) => field !== "servingText" && field !== "drainedAmount",
  ),
});

/** An empty label, for typing one in. */
export const emptyLabel = (): LabelForm => ({
  product: {
    name: "",
    brand: null,
    aisle: "other",
    labelFormat: "us",
    basis: "per_serving",
    servingSize: null,
    servingUnit: "g",
    servingText: null,
    nutritionFor: "as_sold",
    nutrients: [],
    otherColumn: { basis: "none", nutrients: [] },
    netAmount: null,
    netUnit: "g",
    drainedAmount: null,
    piecesPerPack: null,
    barcode: null,
    needsCheck: [],
  },
  photoNumbers: [],
  existing: null,
  similar: [],
  newId: crypto.randomUUID(),
  toCheck: [],
});

export const NUTRIENT_NAMES: Record<Nutrient, string> = {
  energy: "Calories",
  protein: "Protein",
  carbs: "Carbs",
  fat: "Fat",
  saturated_fat: "Saturated fat",
  sugars: "Sugars",
  fiber: "Fiber",
  sodium: "Sodium",
  salt: "Salt",
};
/** In the order of a US label. */
const US: Nutrient[] = [
  "energy",
  "fat",
  "saturated_fat",
  "sodium",
  "carbs",
  "fiber",
  "sugars",
  "protein",
];
const EU: Nutrient[] = [
  "energy",
  "fat",
  "saturated_fat",
  "carbs",
  "sugars",
  "fiber",
  "protein",
  "salt",
];
const NEEDED: Nutrient[] = ["energy", "protein", "carbs", "fat"];

export type LabelRow = {
  nutrient: Nutrient;
  unit: PrintedNutrient["unit"];
  amount: number | null;
  isLess: boolean;
};
/** The printed rows of one nutrient: energy can stand there twice. An empty row if it is not printed. */
export function rowsOf({ product }: LabelForm, nutrient: Nutrient): LabelRow[] {
  const rows = product.nutrients.filter((row) => row.nutrient === nutrient);
  if (rows.length === 0)
    return [
      {
        nutrient,
        unit:
          nutrient === "energy" ? "kcal" : nutrient === "sodium" ? "mg" : "g",
        amount: null,
        isLess: false,
      },
    ];
  return rows.map((row) => ({
    nutrient,
    unit: row.unit,
    amount: row.amount,
    isLess: row.qualifier === "less_than",
  }));
}

/** The table in the order of the pack. The four main values are always there, others only when printed. */
export function tableOf({ product }: LabelForm): Nutrient[] {
  const [mine, other] = product.labelFormat === "eu" ? [EU, US] : [US, EU];
  return [...new Set([...mine, ...other])].filter(
    (nutrient) =>
      NEEDED.includes(nutrient) ||
      product.nutrients.some((row) => row.nutrient === nutrient),
  );
}

/** A food that exists only gets the numbers. */
const OF_A_NEW_FOOD = new Set<ProductDraftField>([
  "name",
  "brand",
  "netAmount",
  "piecesPerPack",
  "barcode",
]);
/** What still has to be looked at and matters for this food. */
export const openFields = ({ toCheck, existing, product }: LabelForm) =>
  toCheck.filter(
    (field) =>
      !(existing && OF_A_NEW_FOOD.has(field)) &&
      !(field === "servingSize" && product.basis !== "per_serving"),
  );

const without = (form: LabelForm, ...fields: ProductDraftField[]) =>
  form.toCheck.filter((field) => !fields.includes(field));

/** "That's right." */
export const confirmField = (
  form: LabelForm,
  field: ProductDraftField,
): LabelForm => ({ ...form, toCheck: without(form, field) });

export function setNutrient(
  form: LabelForm,
  nutrient: Nutrient,
  unit: PrintedNutrient["unit"],
  amount: number | null,
): LabelForm {
  const { product } = form;
  const next: PrintedNutrient = {
    nutrient,
    unit,
    amount,
    printed: amount === null ? "" : `${amount} ${unit}`,
    qualifier: "exact",
  };
  const isRow = (row: PrintedNutrient) =>
    row.nutrient === nutrient && row.unit === unit;
  return {
    ...form,
    product: {
      ...product,
      nutrients: product.nutrients.some(isRow)
        ? product.nutrients.map((row) => (isRow(row) ? next : row))
        : [...product.nutrients, next],
    },
    toCheck: without(form, nutrient),
  };
}

export const setProduct = (
  form: LabelForm,
  change: Partial<ProductDraft>,
): LabelForm => {
  const changed = Object.keys(change);
  return {
    ...form,
    product: { ...form.product, ...change },
    toCheck: form.toCheck.filter((field) => !changed.includes(field)),
  };
};

const usesMl = ({ basis, servingUnit }: ProductDraft) =>
  basis === "per_100ml" || (basis === "per_serving" && servingUnit === "ml");
const hasTable = ({ product }: LabelForm) =>
  product.labelFormat !== "none" &&
  product.nutrients.some((row) => row.amount !== null);

/** null = the table is not complete, or its numbers cannot be true. */
function numbersOf({ product }: LabelForm): Per100g | null {
  const { per100g } = labelToPer100g(product, null);
  const checked = Per100g.safeParse(per100g);
  if (!checked.success) return null;
  const { proteinG, carbsG, fatG, fiberG } = checked.data;
  // The database refuses more: 100 g of food cannot hold it.
  return proteinG + carbsG + fatG + (fiberG ?? 0) <= 105 ? checked.data : null;
}

/** What keeps this label from being saved, in the words of the button; null = ready. */
export function missingInLabel(form: LabelForm): string | null {
  const { product, existing } = form;
  if (!existing && !product.name.trim()) return "Add a name";
  if (!hasTable(form)) return existing ? "Add the numbers" : null;
  for (const nutrient of NEEDED)
    if (
      !product.nutrients.some(
        (row) => row.nutrient === nutrient && row.amount !== null,
      )
    )
      return `Add ${NUTRIENT_NAMES[nutrient].toLowerCase()}`;
  if (product.basis === "per_serving" && !product.servingSize)
    return "Add the serving size";
  return numbersOf(form) ? null : "Check the numbers";
}

const round = (n: number) => Math.round(n * 10) / 10;

/** "2/3 cup" that weighs 55 g: one cup is 82.5 g. */
function householdMeasure(product: ProductDraft): Measure[] {
  const { servingText, servingSize, servingUnit } = product;
  if (!servingText || !servingSize || servingUnit !== "g") return [];
  const read = parseIngredientLine(`${servingText.trim()} food`);
  const unit = MeasureUnit.safeParse(read?.unit);
  // "1 container" is the whole pack, and its weight is saved already.
  if (!read?.quantity || read.name !== "food") return [];
  if (!unit.success || unit.data === "pack") return [];
  const grams = round(servingSize / read.quantity);
  return grams > 0 && grams <= 10_000
    ? [{ unit: unit.data, grams, source: "label" }]
    : [];
}

/** Everything one label adds to what Save writes. Call it only when missingInLabel() says null. */
export function addLabel(input: SaveImportInput, form: LabelForm): void {
  const { product, existing } = form;
  const per100g = hasTable(form) ? numbersOf(form) : null;
  if (existing) {
    if (per100g)
      input.nutrition.push({
        productId: existing.id,
        source: "label",
        per100g,
        ref: null,
        labelAsPrinted: product,
      });
    // They said that this pack is a food they have: next time it is known.
    const alias = aliasKey(scannedName(product));
    if (
      form.similar.some(({ id }) => id === existing.id) &&
      alias !== "" &&
      alias !== aliasKey(existing.name)
    )
      input.aliases.push({ alias, productId: existing.id });
    return;
  }
  const { netAmount, netUnit, drainedAmount, piecesPerPack } = product;
  const net =
    netAmount && netAmount > 0 && netUnit !== "none"
      ? toGrams(netAmount, netUnit, { measures: [], densityGPerMl: 1 })
      : null;
  const share =
    netAmount && drainedAmount && product.nutritionFor === "drained"
      ? drainedAmount / netAmount
      : 1;
  const isWeighed =
    product.basis === "per_serving" && product.servingUnit === "g";
  const made = newFood({
    id: form.newId,
    name: product.name,
    brand: product.brand,
    aisle: product.aisle,
    packG: net && round(net.grams),
    portionG: isWeighed ? product.servingSize : null,
    barcode: barcodeToSave(product.barcode),
    nutrition: per100g ? { source: "label", ref: null, per100g } : null,
    labelAsPrinted: per100g ? product : null,
  });
  input.products.push({
    ...made,
    densityGPerMl: usesMl(product) ? 1 : null,
    usableFraction: share > 0 && share <= 1 ? Math.round(share * 100) / 100 : 1,
    pieceG:
      net && piecesPerPack && piecesPerPack > 0
        ? round(net.grams / piecesPerPack)
        : null,
    measures: householdMeasure(product),
  });
}
