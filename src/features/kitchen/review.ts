// The review of food photos: what is asked, and what the answers save. Pure.

import {
  type Location,
  type ProductInput,
  type SaveImportInput,
  SOURCE_STRENGTH,
  type StockAmount,
} from "@/domain/drafts";
import { aliasKey, nameKey, scannedName } from "@/features/imports/alias";
import { newFood } from "@/features/imports/food-facts";
import type { FoundItem } from "@/features/imports/stored-draft";
import { listOf } from "@/features/meals/words";
import { wordsFor } from "./amounts";
import { capital, exactFood, type SavedFood } from "./foods";
import { type FoodInfo, THERE } from "./stock";

export type Found = FoundItem & {
  /** The label in the photo cannot belong to the saved food that was matched. */
  misfit?: true;
};

/** What a found food is: a saved one, or a new one with this name. */
export type Identity =
  { kind: "saved"; id: string; name: string } | { kind: "new"; name: string };

export type Answer = {
  /** null = unsure and nobody said yet. Then it is not saved. */
  what: Identity | null;
  include: boolean;
  /** Only what somebody tapped. Empty = it is there. */
  amount: StockAmount;
  /** "Same pack, or more than one?" */
  packs: "same" | "more" | null;
  /** Somebody looked at it here, so it need not start as "Still there?". */
  looked: boolean;
};

/**
 * How far apart kinds and brands of one food can be, in grams per 100 g. In USDA's numbers all yogurts, milks, breads, cuts of
 * beef, rices and fish are closer than this; bread crumbs, dry beans instead of canned ones or protein powder are not.
 */
const SAME_FOOD = { proteinG: 10, carbsG: 20, fatG: 20 };

/** The label numbers that Save would give to this saved food. */
const labelFor = ({ nutrition }: Found, saved: SavedFood | undefined) =>
  nutrition.from === "label" &&
  saved &&
  SOURCE_STRENGTH[saved.source] < SOURCE_STRENGTH.label
    ? nutrition.per100g
    : null;
const fits = (
  label: NonNullable<SavedFood["per100g"]>,
  { per100g }: SavedFood,
): boolean =>
  per100g === null ||
  (Math.abs(label.proteinG - per100g.proteinG) <= SAME_FOOD.proteinG &&
    Math.abs(label.carbsG - per100g.carbsG) <= SAME_FOOD.carbsG &&
    Math.abs(label.fatG - per100g.fatG) <= SAME_FOOD.fatG);

/** A label that does not fit the matched food means that the match is probably wrong. Then somebody says which food it is. */
export function askAboutMisfits(
  items: FoundItem[],
  foods: SavedFood[],
): Found[] {
  return items.map((item) => {
    const { match } = item;
    if (match.kind !== "existing" || item.needsLook) return item;
    const saved = foods.find((food) => food.id === match.productId);
    const label = labelFor(item, saved);
    if (!label || !saved || fits(label, saved)) return item;
    return { ...item, needsLook: true, include: false, misfit: true };
  });
}

/** The answers to "Which one?": the matched food, similar ones, and the name that was read as something new. */
export function choicesOf(item: Found, foods: SavedFood[]): Identity[] {
  const { match, alternatives } = item;
  const similar = alternatives.map(
    (food): Identity => ({ kind: "saved", ...food }),
  );
  if (match.kind === "new")
    return [...similar, { kind: "new", name: match.product.name }];
  const { productId: id, name } = match;
  const choices: Identity[] = alternatives.some((food) => food.id === id)
    ? similar
    : [{ kind: "saved", id, name }, ...similar];
  // Two foods with one name could not be told apart later. Then it needs another name, and there is a field for that.
  const read = foundName(item);
  if (!item.misfit || nameKey(read) === nameKey(name)) return choices;
  const other = foods.find((food) => nameKey(food.name) === nameKey(read));
  return [
    ...choices,
    other
      ? { kind: "saved", id: other.id, name: other.name }
      : { kind: "new", name: read },
  ];
}

export const foundName = (item: Found): string => capital(item.draft.name);

export function firstAnswer(item: Found): Answer {
  const what: Identity =
    item.match.kind === "existing"
      ? { kind: "saved", id: item.match.productId, name: item.match.name }
      : { kind: "new", name: item.match.product.name };
  return {
    what: item.needsLook ? null : what,
    include: item.needsLook || item.include,
    amount: THERE,
    packs: null,
    looked: false,
  };
}

/** One pack is what "it is there" says already. */
const worthAsking = ({ amount, unit, level }: StockAmount): boolean =>
  level === "half" ||
  level === "low" ||
  (amount !== null && amount > 0 && !(unit === "pack" && amount === 1));

export type Question = "which" | "packs" | "amount";

/** At most one question per food. Only "which" needs an answer. */
export function questionOf(item: Found, answer: Answer): Question | null {
  if (answer.what === null) return "which";
  if (answer.looked || !answer.include) return null;
  if (item.draft.doubt === "same_item_twice") return "packs";
  return item.suggested && worthAsking(item.suggested) ? "amount" : null;
}

/** A tap on a row that is not a question. Food with a question comes back to it, so a wrong tap is mended by tapping again. */
export function tapped(item: Found, answer: Answer): Answer {
  const first = firstAnswer(item);
  if (questionOf(item, first) === null)
    return { ...answer, include: !answer.include };
  return item.needsLook || !answer.include
    ? first
    : { ...answer, include: false };
}

/** Two lines of a message on a phone 360 px wide hold this much, wherever the first one breaks. */
const TWO_LINES = 60;

/** After Save: the foods nobody answered "Which one?" for. Two names and the number of the others; fewer names if they are long. */
export function notSavedText(items: Found[], answers: Answer[]): string | null {
  const names = [
    ...new Set(
      items.filter((_, i) => answers[i]?.what === null).map(foundName),
    ),
  ];
  if (names.length === 0) return null;
  const text = (shown: number) => {
    const others = names.length - shown;
    const rest = others > 0 ? [`${others} more`] : [];
    return `${listOf([...names.slice(0, shown), ...rest])} not saved`;
  };
  const short = [Math.min(2, names.length), 1]
    .map(text)
    .find((some) => some.length <= TWO_LINES);
  return (
    short ??
    `${names.length === 1 ? "1 food" : `${names.length} foods`} not saved`
  );
}

/** An amount and the name beside it, as At home says them later: "2 cans" and "Black beans". Empty if nobody said how much. */
export function wordsOf(
  { match, draft }: Found,
  what: Identity,
  amount: StockAmount,
  foods: SavedFood[],
): { amount: string; name: string } {
  const read = match.kind === "new" ? match.product : null;
  const food: FoodInfo = (what.kind === "saved" &&
    foods.find(({ id }) => id === what.id)) || {
    id: "",
    aisle: read?.aisle ?? draft.aisle,
    foodGroup: "other",
    packG: read?.packG ?? null,
    pieceG: read?.pieceG ?? null,
    densityGPerMl: read?.densityGPerMl ?? null,
    name: what.name,
  };
  return wordsFor({ ...food, name: what.name }, amount);
}

export function questionText(
  item: Found,
  question: Question,
  foods: SavedFood[],
): string {
  const { suggested } = item;
  const { what } = firstAnswer(item);
  if (question === "which" || !what) return "Which one?";
  if (question === "packs") return "Seen twice";
  if (!suggested || suggested.level === "low") return "Nearly empty?";
  if (suggested.level === "half") return "Half left?";
  return `${wordsOf(item, what, suggested, foods).amount} left?`;
}

/** More than one pack: the counts of all photos together, if each photo gave one. */
export function morePacks({ draft, seenCounts }: Found): StockAmount {
  let sum = 0;
  for (const count of seenCounts) {
    if (count === null) return THERE;
    sum += count;
  }
  return sum > 1 ? { ...THERE, amount: sum, unit: draft.countOf } : THERE;
}

/** Unsure first, then the other questions, then new food, then known. The order never changes while answering. */
export function reviewOrder(items: Found[]): number[] {
  const rank = (item: Found) => {
    const question = questionOf(item, firstAnswer(item));
    if (question === "which") return 0;
    if (question) return 1;
    return item.match.kind === "new" ? 2 : 3;
  };
  return items
    .map((item, index) => ({ index, rank: rank(item) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(({ index }) => index);
}

/** Typed words: a food that is saved already, or a new one. */
export function named(text: string, foods: SavedFood[]): Identity {
  const food = exactFood(text, foods);
  return food
    ? { kind: "saved", id: food.id, name: food.name }
    : { kind: "new", name: capital(text.trim()).slice(0, 120) };
}

/** The food to create. Another name than the one that was read is another food, so numbers looked up by name or barcode no longer fit; a label in the photo does. */
function foodToCreate(item: Found, name: string, id: string): ProductInput {
  const read = item.match.kind === "new" ? item.match.product : null;
  if (read && nameKey(read.name) === nameKey(name)) return { ...read, name };
  const { draft, nutrition } = item;
  return newFood({
    id: read?.id ?? id,
    name,
    brand: draft.brand,
    aisle: draft.aisle,
    location: item.location,
    packG: read?.packG ?? null,
    barcode: read?.barcode ?? null,
    nutrition:
      nutrition.from === "label" && nutrition.per100g
        ? { source: "label", ref: null, per100g: nutrition.per100g }
        : null,
  });
}

/**
 * Everything Save writes. `newIds` are made once per review, one per item, so that a second try creates nothing twice.
 * A name is learned only when the photo was read without doubt: "cheese" must not mean cream cheese for ever.
 * Numbers that do not fit a saved food are never written, whatever was tapped: a tap says which food it is, not that the label was read right.
 */
export function reviewInput(
  items: Found[],
  answers: Answer[],
  foods: SavedFood[],
  newIds: string[],
): SaveImportInput {
  const input: SaveImportInput = {
    products: [],
    nutrition: [],
    aliases: [],
    recipes: [],
    stock: [],
  };
  const created = new Map<string, string>();
  items.forEach((item, i) => {
    const answer = answers[i];
    if (!answer?.include || !answer.what) return;
    const { what } = answer;
    const { draft, match } = item;
    let location: Location = item.location;
    let productId: string;
    if (what.kind === "saved") {
      productId = what.id;
      const saved = foods.find((food) => food.id === what.id);
      if (saved && draft.location === "unknown") location = saved.location;
      const label = labelFor(item, saved);
      if (
        label &&
        saved &&
        fits(label, saved) &&
        !input.nutrition.some((update) => update.productId === productId)
      )
        input.nutrition.push({
          productId,
          source: "label",
          per100g: label,
          ref: null,
          labelAsPrinted: draft.label[0] ?? null,
        });
    } else {
      const product = foodToCreate(item, what.name, newIds[i] ?? "");
      // The other phone may have saved it since the photos were read. A barcode exists once.
      const since =
        product.barcode !== null &&
        foods.find((food) => food.barcode === product.barcode);
      if (since) product.id = since.id;
      const key = `${nameKey(product.name) || product.name} ${nameKey(product.brand ?? "")}`;
      const same = created.get(key);
      productId = same ?? product.id;
      if (!same) {
        created.set(key, product.id);
        if (!since) input.products.push(product);
      }
    }
    const alias = aliasKey(scannedName(draft));
    // A learned name that led to the wrong food moves on. The own name of a saved food never does.
    const learns = item.misfit
      ? match.kind === "existing" &&
        match.how === "alias" &&
        match.productId !== productId
      : item.needsLook &&
        draft.doubt !== "identity" &&
        alias !== aliasKey(what.name);
    if (
      learns &&
      alias !== "" &&
      !input.aliases.some((other) => other.alias === alias)
    )
      input.aliases.push({ alias, productId });
    input.stock.push({
      productId,
      location,
      amount: answer.amount,
      needsCheck: item.needsCheck && !answer.looked,
      isStaple: null,
    });
  });
  return input;
}
