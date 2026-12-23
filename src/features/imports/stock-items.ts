// From what a scan saw to the rows of the review: one row per thing, matched to our foods, with numbers only from a place that can be trusted. Pure.
import { starterProduct } from "../../content/starter.ts";
import type {
  LabelDraft,
  ProductDraft,
  ProductInput,
  StockAmount,
  StockDraft,
  StockItemDraft,
} from "../../domain/drafts.ts";
import { labelToPer100g, toGrams } from "../../domain/normalize.ts";
import { barcodeToSave } from "./ai/barcodes.ts";
import { labelIsSound } from "./ai/label-checks.ts";
import { mergeItems, startsAsCheck } from "./ai/merge-items.ts";
import type { DbFood } from "./ai/off-lookup.ts";
import { scannedName } from "./alias.ts";
import { newFood, placeOf } from "./food-facts.ts";
import {
  everydayFood,
  type FoodIndex,
  findKnown,
  findSimilar,
} from "./match-food.ts";
import type { FoundItem } from "./stored-draft.ts";

/** Requests to Open Food Facts for one scan. They ask people not to send more than ten a minute. */
export const MAX_LOOKUPS = 10;

export type LookUp = (
  barcode: string,
  seen: { name: string; brand: string | null },
) => Promise<DbFood | null>;

const NOTHING_SAID: StockAmount = {
  amount: null,
  unit: null,
  level: null,
  packG: null,
  isRough: false,
};

/** More than this is misread: nobody has a thousand packs or a pack of 100 kg at home. */
const MOST = { count: 1000, packG: 100_000 };

/** The size of one pack in grams, if it is printed. Drinks count as water: good enough for "how much is left". */
function packGrams(item: Pick<StockItemDraft, "packSize" | "packUnit">) {
  if (!item.packSize || item.packSize <= 0 || item.packUnit === "none")
    return null;
  const grams = toGrams(item.packSize, item.packUnit, {
    measures: [],
    densityGPerMl: 1,
  });
  const size = grams && Math.round(grams.grams * 10) / 10;
  return size && size <= MOST.packG ? size : null;
}

function suggest(item: StockItemDraft): StockAmount | null {
  if (item.level !== "unknown") return { ...NOTHING_SAID, level: item.level };
  if (
    item.count === null ||
    item.count <= 0 ||
    item.count > MOST.count ||
    item.doubt === "amount"
  )
    return null;
  return { ...NOTHING_SAID, amount: item.count, unit: item.countOf };
}

const asPrinted = (item: StockItemDraft, label: LabelDraft): ProductDraft => ({
  ...label,
  name: item.name,
  brand: item.brand,
  aisle: item.aisle,
  netAmount: item.packSize,
  netUnit: item.packUnit,
  drainedAmount: null,
  piecesPerPack: null,
  barcode: item.barcode,
  needsCheck: [],
});

/** A label in the photo, but only if nothing about it looks wrong: nobody checks its numbers in a scan. */
const labelOf = (item: StockItemDraft) => {
  const label = item.label[0];
  const per100g =
    label && labelIsSound(label) ? labelToPer100g(label, null).per100g : null;
  return label && per100g ? { label, per100g } : null;
};

export async function stockItems(
  draft: StockDraft,
  index: FoodIndex,
  lookUp: LookUp,
): Promise<FoundItem[]> {
  const known = (item: StockItemDraft) => findKnown(item, index);
  const rows = mergeItems(
    draft.items.filter((item) => item.name.trim() !== ""),
    (item) => known(item)?.food.id ?? null,
  );
  // Only a barcode can find a branded food. Known ones and readable labels need no request.
  const toLookUp = rows
    .filter(({ item }) => item.barcode && !known(item) && !labelOf(item))
    .slice(0, MAX_LOOKUPS);
  const found = new Map(
    await Promise.all(
      toLookUp.map(
        async ({ item }) =>
          [item, await lookUp(item.barcode ?? "", item)] as const,
      ),
    ),
  );

  const items = rows.map(({ item, seenCounts }): FoundItem => {
    const match = known(item);
    const label = labelOf(item);
    const similar = match ? [] : findSimilar(item, index);
    const common = {
      draft: item,
      suggested: suggest(item),
      amount: NOTHING_SAID,
      needsCheck: startsAsCheck(item, draft.items, match !== null),
      needsLook: item.doubt === "identity" || similar.length > 0,
      include: item.doubt !== "identity" && similar.length === 0,
      seenCounts,
    };
    if (match) {
      const offered = item.doubt === "identity" ? findSimilar(item, index) : [];
      return {
        ...common,
        match: {
          kind: "existing",
          productId: match.food.id,
          name: match.food.name,
          how: match.how,
        },
        alternatives: offered
          .filter((food) => food.id !== match.food.id)
          .map(({ id, name }) => ({ id, name })),
        nutrition: {
          from: label ? "label" : "known",
          refName: match.food.name,
          per100g: label?.per100g ?? null,
        },
        location:
          item.location === "unknown" ? match.food.location : item.location,
        isStaple: match.food.isStaple,
      };
    }
    const { product, nutrition } = newProduct(
      item,
      label,
      found.get(item) ?? null,
      index,
    );
    return {
      ...common,
      match: { kind: "new", product },
      alternatives: similar.map(({ id, name }) => ({ id, name })),
      nutrition,
      location: product.location,
      isStaple: false,
    };
  });
  const rank = (item: FoundItem) =>
    item.needsLook ? 0 : item.match.kind === "new" ? 1 : 2;
  return items.toSorted((a, b) => rank(a) - rank(b));
}

function newProduct(
  item: StockItemDraft,
  label: ReturnType<typeof labelOf>,
  food: DbFood | null,
  index: FoodIndex,
): { product: ProductInput; nutrition: FoundItem["nutrition"] } {
  const id = crypto.randomUUID();
  const code = barcodeToSave(item.barcode);
  const seen = {
    barcode: code !== null && index.usedBarcodes.has(code) ? null : code,
    packG: item.countOf === "pack" ? packGrams(item) : null,
  };
  const place = (aisle: ProductInput["aisle"]) =>
    item.location === "unknown" ? placeOf(item.name, aisle) : item.location;
  const make = (nutrition: Parameters<typeof newFood>[0]["nutrition"]) => {
    const product = newFood({
      id,
      name: item.name,
      brand: item.brand,
      aisle: item.aisle,
      ...seen,
      nutrition,
      labelAsPrinted: label && asPrinted(item, label.label),
    });
    return { ...product, location: place(product.aisle) };
  };
  if (label)
    return {
      product: make({ source: "label", ref: null, per100g: label.per100g }),
      nutrition: { from: "label", refName: null, per100g: label.per100g },
    };
  if (food) {
    const per100g = {
      kcal: food.kcal,
      proteinG: food.protein,
      carbsG: food.carbs,
      fatG: food.fat,
      fiberG: food.fiber,
      satFatG: null,
      sugarsG: null,
      sodiumMg: null,
    };
    return {
      product: make({
        source: "database",
        ref: `off:${food.code}`.slice(0, 60),
        per100g,
      }),
      nutrition: {
        from: "database",
        refName: scannedName({ name: food.name, brand: food.brand || null }),
        per100g,
      },
    };
  }
  // A brand is one certain recipe (Greek yogurt differs a lot), so general values are only for food without one.
  const everyday =
    item.brand === null && item.doubt !== "identity"
      ? everydayFood(item.name)
      : null;
  if (everyday) {
    const usual = starterProduct(everyday, id);
    const product = {
      ...usual,
      barcode: seen.barcode,
      packG: seen.packG ?? usual.packG,
      location: item.location === "unknown" ? usual.location : item.location,
    };
    return {
      product,
      nutrition: {
        from: "generic",
        refName: usual.name,
        per100g: usual.per100g,
      },
    };
  }
  const product = make(null);
  return {
    product,
    nutrition: { from: "missing", refName: null, per100g: product.per100g },
  };
}
