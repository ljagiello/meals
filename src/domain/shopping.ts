// The shared shopping list as the phone shows it. What to buy is decided by home_check() and sync_shopping_list() in the database,
// the only place that knows plan and stock. Here: grouping, amounts for the shelf, and changes that show before they are sent.
import { z } from "zod";
import { Slot } from "./drafts.ts";
import { type InStock, type MealUse, whatFor } from "./needs.ts";
import { isSoldByVolume, sizeText } from "./size-text.ts";
import { nameOfOne } from "./step-text.ts";

export const AISLES = [
  "produce",
  "bakery",
  "meat_fish",
  "dairy_eggs",
  "dry_goods",
  "canned",
  "spices_sauces",
  "snacks",
  "drinks",
  "frozen",
  "other",
] as const;
/** In the order of a walk through the shop. */
export type Aisle = (typeof AISLES)[number];

const text = z.string();
/** A meal that misses the food if nobody buys it. */
export const ForMeal = z.object({
  mealId: text,
  date: text,
  slot: Slot,
  dish: text,
  /** Herbs, for example: the dish is fine without it. */
  canDoWithout: z.boolean(),
});
export type ForMeal = z.infer<typeof ForMeal>;
export const ShopLine = z.object({
  id: text,
  productId: text.nullable(),
  label: text,
  aisle: text,
  /** Where it is kept at home: fridge, freezer or cupboard. */
  location: text.nullable(),
  storeId: text.nullable(),
  source: z.enum(["plan", "staple", "manual"]),
  /** "check" = maybe at home. */
  state: z.enum(["buy", "check"]),
  /** To buy on this list in total. */
  needG: z.number(),
  /** Bought on this list so far. */
  boughtG: z.number(),
  /** Bought before the last tick. An untick goes back to it. */
  beforeG: z.number(),
  packG: z.number().nullable(),
  pieceG: z.number().nullable(),
  densityGPerMl: z.number().nullable(),
  /** An amount somebody typed: "2 bags". */
  note: text.nullable(),
  checkedAt: text.nullable(),
  checkedBy: text.nullable(),
  isNeeded: z.boolean(),
  /** A recipe that needs it does not say how much. needG is only what the others need, often 0. */
  amountOpen: z.boolean().default(false),
  /** Always kept at home. */
  isStaple: z.boolean().optional(),
  /** What it is for, in order. Missing for what was just typed and in a list that a phone has kept since before this existed. */
  meals: z.array(ForMeal).optional(),
});
export type ShopLine = z.infer<typeof ShopLine>;
const List = z.object({ id: text, dates: z.array(text), createdAt: text });
export const Shopping = z.object({
  /** Null = nobody asked for a list. */
  list: List.nullable(),
  lines: z.array(ShopLine),
  /** The last tick of each account: which shop, and when. */
  visits: z.array(z.object({ userId: text, storeId: text, at: text })),
});
export type Shopping = z.infer<typeof Shopping>;

/* ---------- what a line is ---------- */

/** not_needed = bought, but every meal that wanted it was canceled or replaced. The food is at home and counts for other meals. */
export type LineView = "check" | "open" | "open_more" | "done" | "not_needed";
/** The phones and the planner never write the same column, so there is nothing to merge: the view is derived. */
export function lineView(
  l: Pick<ShopLine, "state" | "needG" | "boughtG" | "checkedAt" | "isNeeded">,
): LineView {
  if (l.checkedAt === null) return l.state === "check" ? "check" : "open";
  if (!l.isNeeded) return "not_needed";
  return l.boughtG >= 0.95 * l.needG ? "done" : "open_more";
}

const CANNED = /^canned (.)/i;

export type Shop = { id: string; name: string; position: number };
/** Shop, then aisle, then name: nothing moves when it is ticked. */
export function groupLines(lines: ShopLine[], shops: Shop[]) {
  const buy = lines.filter(
    (l) => !["check", "not_needed"].includes(lineView(l)),
  );
  const order: readonly string[] = AISLES;
  const aisle = (l: ShopLine) => order.indexOf(l.aisle);
  /** As most rows read: "2 cans, Tuna" stands between "Tomato paste" and "White beans". */
  const name = (l: ShopLine) => l.label.replace(CANNED, "$1");
  const inOrder = (list: ShopLine[]) =>
    list.toSorted(
      (a, b) =>
        aisle(a) - aisle(b) ||
        name(a).localeCompare(name(b)) ||
        a.id.localeCompare(b.id),
    );
  const known = shops.toSorted(
    (a, b) => a.position - b.position || a.name.localeCompare(b.name),
  );
  const elsewhere = buy.filter((l) => !shops.some((s) => s.id === l.storeId));
  return {
    shops: [
      ...known.map((shop) => ({
        shop,
        lines: inOrder(buy.filter((l) => l.storeId === shop.id)),
      })),
      // Only if the household has deleted its shops.
      { shop: null, lines: inOrder(elsewhere) },
    ].filter((group) => group.lines.length > 0),
    maybe: inOrder(lines.filter((l) => lineView(l) === "check")),
    notNeeded: inOrder(lines.filter((l) => lineView(l) === "not_needed")),
  };
}

/* ---------- what it is for ---------- */

/**
 * What was at home without what this list has brought, as one plain amount. A tick changes how sure the amount is and when the food was
 * last seen, but never this sum, so an item is for the same meals before and after it.
 */
function without(boughtG: number, stock: InStock[]): InStock[] {
  const grams =
    stock.reduce((sum, { estG, lowG }) => sum + (estG ?? lowG), 0) - boughtG;
  const [first] = stock;
  return first && grams > 0
    ? [
        {
          productId: first.productId,
          estG: grams,
          lowG: grams,
          highG: grams,
          isLow: false,
          isStale: false,
        },
      ]
    : [];
}

/** The meals on the days of the list that miss this food if nobody buys it. The meals before them take first, on other days too. */
export function mealsFor(
  line: Pick<
    ShopLine,
    "productId" | "source" | "state" | "boughtG" | "checkedAt"
  >,
  dates: string[],
  uses: MealUse[],
  stock: InStock[],
): ForMeal[] {
  const { productId, source, state, boughtG, checkedAt } = line;
  if (productId === null) return [];
  // Bought, and nobody knows how much. The plan asks for such a food only when none is there.
  const isAllNew = checkedAt !== null && boughtG === 0 && source !== "manual";
  const before = isAllNew ? [] : without(boughtG, stock);
  // Nobody ticks what is maybe at home. There the doubt itself counts.
  const there = state === "check" ? stock : before;
  return whatFor(productId, uses, there, 0)
    .filter(({ date }) => dates.includes(date))
    .map(({ mealId, date, slot, dish, canDoWithout }) => ({
      mealId,
      date,
      slot,
      dish,
      canDoWithout,
    }));
}

/* ---------- how much ---------- */

/** Whole packs; 5 % short is fine: 510 g needed is one 500 g pack, not two. Same rule as private.buy_g(). */
export function buyAmount(needG: number, packG: number | null): number {
  return packG === null
    ? needG
    : Math.max(1, Math.ceil(needG / packG - 0.05)) * packG;
}
const oneDecimal = (n: number) => Math.round(n * 10) / 10;

/**
 * Everything bought on this list once the line is ticked. The tick carries this total, so sending it again, or late, buys nothing twice.
 * 0 = bought, but nobody knows how much: no number is made up.
 */
export function tickTotal(
  l: Pick<ShopLine, "source" | "needG" | "boughtG" | "packG" | "amountOpen">,
): number {
  if ((l.source === "manual" || l.amountOpen) && l.needG <= l.boughtG)
    return l.boughtG;
  const missing = Math.max(0, l.needG - l.boughtG);
  return oneDecimal(l.boughtG + buyAmount(missing, l.packG));
}

/** "Freeze the rest?" What a pack much bigger than needed leaves over, in grams, or 0 if it is not worth asking. */
export function restToFreeze(
  l: Pick<
    ShopLine,
    | "source"
    | "needG"
    | "boughtG"
    | "packG"
    | "aisle"
    | "location"
    | "amountOpen"
  >,
): number {
  if (l.amountOpen) return 0; // nobody knows what is left over
  if (l.location === "freezer") return 0;
  if (l.aisle !== "meat_fish" && l.aisle !== "bakery") return 0;
  const total = tickTotal(l);
  const rest = total - l.needG;
  return rest >= 250 && rest >= (total - l.boughtG) / 3 ? oneDecimal(rest) : 0;
}

type Amount = Pick<
  ShopLine,
  "label" | "aisle" | "packG" | "pieceG" | "densityGPerMl"
>;
const plural = (n: number, one: string) =>
  n === 1 ? `1 ${one}` : `${n} ${one}s`;

/** Sold by the piece: eggs, peppers, a head of garlic. Tortillas have a piece, too, but come in packs. */
const isCounted = ({ aisle, packG, pieceG }: Amount): boolean =>
  pieceG !== null &&
  (packG === null ||
    ((aisle === "dairy_eggs" || aisle === "produce") && pieceG <= packG));

/** Grams as somebody would ask for them in the shop: "24" eggs, "2 packs", "1.25 lb", "48 oz", "½ gal". At most 8 characters: the column is 60 px wide. */
function shelfText(l: Amount, g: number): string {
  const count = (size: number) => Math.max(1, Math.ceil(g / size - 0.05));
  if (l.pieceG !== null && isCounted(l)) return String(count(l.pieceG));
  if (l.pieceG !== null && l.packG !== null && l.pieceG < l.packG) {
    const packs = count(l.packG);
    return packs > 9 ? `${packs} pk` : plural(packs, "pack");
  }
  // Broth stands next to the cans and comes in cartons.
  if (l.packG !== null && !isSoldByVolume(l)) {
    if (l.aisle === "canned") return plural(count(l.packG), "can");
    if (l.aisle === "bakery") return String(count(l.packG));
  }
  return sizeText(l, g);
}

/** The left column: what is still to buy, or what the tick bought, in the same words: a number never changes under the finger. Empty if nobody said how much. */
export function amountText(l: ShopLine): string {
  if (l.note) return l.note;
  const view = lineView(l);
  const g =
    view === "not_needed"
      ? l.boughtG
      : view === "done"
        ? l.boughtG - l.beforeG || l.boughtG
        : tickTotal(l) - l.boughtG;
  return g > 0 ? shelfText(l, g) : "";
}

/** "3 lb" is not all of it: another dish needs some, too, and nobody knows how much. */
export const isAtLeast = (l: ShopLine): boolean =>
  l.amountOpen &&
  ["open", "check"].includes(lineView(l)) &&
  amountText(l) !== "";

/**
 * The name next to it: "1" and "Lemon", "2" and "Lemons". A bunch is one, what is in it is not: "1" and "Chives".
 * "2 cans" says already that they are canned.
 */
export function nameText(l: ShopLine): string {
  const amount = amountText(l);
  if (/ cans?$/.test(amount))
    return l.label.replace(CANNED, (_, first: string) => first.toUpperCase());
  const isOne = !l.note && isCounted(l) && amount === "1";
  return isOne && l.pieceG !== l.packG ? nameOfOne(l.label) : l.label;
}

/* ---------- something written by hand ---------- */

const UNITS =
  /^(lbs?|oz|g|kg|gal|qt|cans?|bags?|packs?|pk|jars?|rolls?|box(es)?|bunch|dozen|tubs?|cups?)$/i;
/** "2 bags ice" is "2 bags" and "Ice". If the amount is too long for the column, everything stays in the name. */
export function readTyped(text: string): {
  label: string;
  note: string | null;
} {
  const clean = text.trim().replace(/\s+/g, " ").slice(0, 120);
  const name = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const found = clean.match(/^([\d½¼¾][\d.,/½¼¾]*) ?([a-z]+)?\b ?(.*)$/i);
  if (!found) return { label: name(clean), note: null };
  const [, number = "", word = "", rest = ""] = found;
  const amount = UNITS.test(word)
    ? { note: `${number} ${word.toLowerCase()}`, label: rest }
    : { note: number, label: `${word} ${rest}`.trim() };
  return amount.note.length <= 7 && /^\p{L}/u.test(amount.label)
    ? { label: name(amount.label), note: amount.note }
    : { label: name(clean), note: null };
}

/** Which aisle a typed word belongs to, so that it stands beside similar things. The first match wins. */
const AISLE_WORDS: [Aisle, RegExp][] = [
  [
    "other",
    /\b(paper|towels?|soap|detergent|foil|wrap|bags?|sponges?|shampoo|tooth\w*|bleach|cleaner|napkins?|batter(y|ies)|candles?|flowers?)\b/i,
  ],
  ["frozen", /\b(frozen|ice|ice cream|popsicles?)\b/i],
  ["canned", /\b(canned|cans?|tinned)\b/i],
  [
    "spices_sauces",
    /\b(salt|pepper(corns)?|spices?|cinnamon|paprika|cumin|oregano|vanilla|mustard|ketchup|mayo(nnaise)?|sauce|salsa|oil|vinegar|honey|syrup|jam|peanut butter|dressing|pesto|broth|stock)\b/i,
  ],
  [
    "snacks",
    /\b(chips|crackers|cookies|chocolate|candy|nuts|almonds|walnuts|pretzels|popcorn|granola bars?|snacks?|gum)\b/i,
  ],
  [
    "drinks",
    /\b(water|juice|soda|cola|coffee|tea|beer|wine|seltzer|lemonade|cider)\b/i,
  ],
  [
    "bakery",
    /\b(bread|bagels?|buns?|rolls|tortillas?|pita|baguettes?|croissants?|muffins?|cakes?|naan)\b/i,
  ],
  [
    "dairy_eggs",
    /\b(milk|eggs?|butter|cheese|cheddar|feta|mozzarella|parmesan|yogurts?|cream|kefir|cottage)\b/i,
  ],
  [
    "meat_fish",
    /\b(chicken|beef|pork|turkey|ham|bacon|sausages?|steaks?|fish|salmon|cod|tuna|shrimp|lamb|meat|salami|kielbasa)\b/i,
  ],
  [
    "produce",
    /\b(apples?|bananas?|lemons?|limes?|oranges?|\w*berries|grapes|avocados?|tomato(es)?|potato(es)?|onions?|garlic|carrots?|peppers|cucumbers?|lettuce|spinach|broccoli|salad|herbs|basil|parsley|cilantro|dill|mushrooms?|celery|zucchini|cabbage|kale|ginger|peaches|pears?|melon|mango(es)?|fruit|vegetables|beets?|corn)\b/i,
  ],
  [
    "dry_goods",
    /\b(rice|pasta|spaghetti|noodles|flour|sugar|oats|oatmeal|cereal|beans|lentils|quinoa|yeast|couscous|breadcrumbs)\b/i,
  ],
];
export const aisleOf = (label: string): Aisle =>
  AISLE_WORDS.find(([, words]) => words.test(label))?.[0] ?? "other";

/** Where a new hand-written line stands until the database has answered: with its aisle, else on the longest list. */
export function likelyShop(aisle: string, lines: ShopLine[], shops: Shop[]) {
  const longest = (some: ShopLine[]) => {
    const size = (shop: Shop) =>
      some.filter((l) => l.storeId === shop.id).length;
    const best = shops.toSorted((a, b) => size(b) - size(a))[0];
    return best && size(best) > 0 ? best.id : null;
  };
  return (
    (aisle === "other"
      ? null
      : longest(lines.filter((l) => l.aisle === aisle))) ??
    longest(lines) ??
    shops[0]?.id ??
    null
  );
}

/* ---------- who is in which shop ---------- */

const TWO_HOURS = 2 * 60 * 60 * 1000;
/** Who else is in which shop: the last tick of another account, made on this list and less than two hours ago. */
export function whoIsHere(
  { list, visits }: Shopping,
  storeId: string,
  me: string,
  now: number,
): string[] {
  if (!list) return [];
  return visits
    .filter(
      (v) =>
        v.storeId === storeId &&
        v.userId !== me &&
        now - Date.parse(v.at) < TWO_HOURS &&
        Date.parse(v.at) >= Date.parse(list.createdAt),
    )
    .map((v) => v.userId);
}

/** The person behind an account. Null = nobody knows, and nobody is guessed. */
export const nameOf = (
  userId: string | null,
  people: { name: string; userId: string | null }[],
): string | null =>
  people.find((p) => userId !== null && p.userId === userId)?.name ?? null;

/* ---------- changes: shown at once, kept on the phone until they are sent ---------- */

const change = z.object({ id: text, at: text });
const onLine = change.extend({ item: text, label: text });
/** One tap, as a target: making the same change twice gives the same list. `at` = the moment of the tap. */
export const Change = z.discriminatedUnion("kind", [
  onLine.extend({
    kind: z.literal("tick"),
    checked: z.boolean(),
    /** Everything bought on this list after the tap. */
    boughtG: z.number(),
    /** The shop whose heading the line stood under. */
    storeId: text.nullable(),
  }),
  onLine.extend({ kind: z.literal("freeze"), grams: z.number() }),
  /** Takes back a freeze: `freeze` is the id of that change. */
  onLine.extend({ kind: z.literal("unfreeze"), freeze: text }),
  onLine.extend({ kind: z.literal("move"), storeId: text }),
  /** "I already have this" (enough) or "Buy". */
  onLine.extend({ kind: z.literal("answer"), enough: z.boolean() }),
  /** Takes back an answer: `answer` is the id of that change, `line` the line as it was. */
  onLine.extend({
    kind: z.literal("takeBack"),
    answer: text,
    line: ShopLine,
  }),
  onLine.extend({
    kind: z.literal("add"),
    note: text.nullable(),
    aisle: text,
    /** Where it stands until the database has answered. */
    likelyStoreId: text.nullable(),
    /** The shop it had before it was removed. Null = the database suggests one. */
    storeId: text.nullable(),
  }),
  onLine.extend({ kind: z.literal("remove") }),
  change.extend({ kind: z.literal("days"), dates: z.array(text) }),
  change.extend({ kind: z.literal("finish"), list: text }),
  change.extend({
    kind: z.literal("reopen"),
    list: List,
    lines: z.array(ShopLine),
  }),
]);
export type Change = z.infer<typeof Change>;
type ChangeOf<K extends Change["kind"]> = Extract<Change, { kind: K }>;

const tick = (l: ShopLine, c: ChangeOf<"tick">, me: string): ShopLine => {
  if (!c.checked) {
    const boughtG = Math.min(c.boughtG, l.boughtG);
    const ticked = boughtG > 0;
    return {
      ...l,
      boughtG,
      checkedAt: ticked ? l.checkedAt : null,
      checkedBy: ticked ? l.checkedBy : null,
    };
  }
  const boughtG = Math.max(c.boughtG, l.boughtG);
  const isNew = l.checkedAt === null || boughtG > l.boughtG;
  return {
    ...l,
    state: "buy",
    boughtG,
    beforeG: boughtG > l.boughtG ? l.boughtG : l.beforeG,
    storeId: c.storeId ?? l.storeId,
    checkedAt: l.checkedAt ?? c.at,
    checkedBy: isNew ? me : l.checkedBy,
  };
};

/** What the database will make of a change, as far as the phone can know. The next fetch replaces it. */
export function applyChange(
  shopping: Shopping,
  change: Change,
  me: string,
): Shopping {
  const { lines } = shopping;
  const edit = (item: string, to: (l: ShopLine) => ShopLine) => ({
    ...shopping,
    lines: lines.map((l) => (l.id === item ? to(l) : l)),
  });
  const without = (item: string) => ({
    ...shopping,
    lines: lines.filter((l) => l.id !== item),
  });
  switch (change.kind) {
    case "tick":
      return edit(change.item, (l) => tick(l, change, me));
    case "move":
      return edit(change.item, (l) => ({ ...l, storeId: change.storeId }));
    case "answer":
      return change.enough
        ? without(change.item)
        : edit(change.item, (l) => ({ ...l, state: "buy" }));
    case "takeBack": {
      const { line } = change;
      const same = (l: ShopLine) =>
        l.id === line.id ||
        (l.productId !== null && l.productId === line.productId);
      return {
        ...shopping,
        lines: [...lines.filter((l) => !same(l)), line],
      };
    }
    case "add":
      return shopping.list === null || lines.some((l) => l.id === change.item)
        ? shopping
        : {
            ...shopping,
            lines: [
              ...lines,
              {
                id: change.item,
                productId: null,
                label: change.label,
                aisle: change.aisle,
                location: null,
                storeId: change.storeId ?? change.likelyStoreId,
                source: "manual",
                state: "buy",
                needG: 0,
                boughtG: 0,
                beforeG: 0,
                packG: null,
                pieceG: null,
                densityGPerMl: null,
                note: change.note,
                checkedAt: null,
                checkedBy: null,
                isNeeded: true,
                amountOpen: false,
              },
            ],
          };
    case "remove":
      return without(change.item);
    case "days":
      return shopping.list
        ? { ...shopping, list: { ...shopping.list, dates: change.dates } }
        : shopping;
    case "finish":
      return shopping.list?.id === change.list
        ? { ...shopping, list: null, lines: [] }
        : shopping;
    case "reopen":
      return shopping.list
        ? shopping
        : { ...shopping, list: change.list, lines: change.lines };
    case "freeze":
    case "unfreeze":
      return shopping;
  }
}

/* ---------- the days ---------- */

/** "Tue 22 to Fri 25", or "Tue 22, Thu 24" if a day is left out. `name` turns a date into "Tue 22". */
export function daysText(
  dates: string[],
  name: (date: string) => string,
): string {
  const sorted = [...new Set(dates)].toSorted();
  const runs: [string, string][] = [];
  for (const date of sorted) {
    const last = runs.at(-1);
    const next = last
      ? Math.round((Date.parse(date) - Date.parse(last[1])) / 86_400_000)
      : 0;
    if (last && next === 1) last[1] = date;
    else runs.push([date, date]);
  }
  return runs
    .map(([from, to]) =>
      from === to ? name(from) : `${name(from)} to ${name(to)}`,
    )
    .join(", ");
}
