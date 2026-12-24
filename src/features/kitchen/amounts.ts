// How much there is: the words on the row, the choices in the sheet, and what somebody types. Pure.
import { StockAmount } from "@/domain/drafts";
import { toGrams } from "@/domain/normalize";
import {
  countText,
  densityOf,
  inRow,
  isSoldByVolume,
  ML,
  type PackWord,
  packWord,
  pieceWord,
  sizeText,
} from "@/domain/size-text";
import { NUMBER, nameOfOne, parseNumber, unitOf } from "@/domain/step-text";
import { nameKey } from "@/features/imports/alias";
import type { FoodInfo, StockRow } from "./stock";

const LB = 453.6;
const oneDecimal = (n: number) => Math.round(n * 10) / 10;
const sized = (food: FoodInfo) => ({ ...food, label: food.name });
/** The size of one pack: of this one, or the usual one. */
export const packOf = ({ food, state }: StockRow): number | null =>
  state?.pack_g ?? food.packG;

/** null = there is no telling. */
function gramsOf(row: StockRow): number | null {
  const packG = packOf(row);
  const { amount, unit, level } = row.state ?? {};
  if (amount !== null && amount !== undefined) {
    const each = unit === "g" ? 1 : unit === "piece" ? row.food.pieceG : packG;
    return each === null ? null : amount * each;
  }
  if (packG === null || !level || level === "low") return null;
  return level === "full" ? packG : packG / 2;
}

/** The meals took all of a guess, as far as anybody can tell. The database leaves a little, and "Still there?" asks. */
const isUsedUp = (row: StockRow): boolean => {
  const { amount = null, at_least_g = null } = row.state ?? {};
  return (
    amount !== null &&
    at_least_g !== null &&
    at_least_g <= 0 &&
    amount <= 0.2 * (packOf(row) ?? 5 * 30)
  );
};

/** Lemons are counted, cans and bunches have a word for one of them, and milk has a size. */
type Kind = "pieces" | "packs" | "size";
type Measured = {
  kind: Kind;
  /** How much there is, counted like that. */
  n: number | null;
  /** What one of them is called. null = nobody knows more than "a pack". */
  word: PackWord | null;
  /** Its grams. */
  each: number | null;
};
function measured(row: StockRow): Measured {
  const { food, state } = row;
  const { pieceG } = food;
  const packG = packOf(row);
  const grams = gramsOf(row);
  const { amount = null, unit = null, level = null } = state ?? {};
  // A head of garlic is a piece with a name. Eggs and lemons are only counted, and bay leaves not even that.
  const pieceName = pieceWord(sized(food));
  const isCounted = pieceG !== null && pieceG >= 5 && !pieceName;
  if (isCounted || (unit === "piece" && !pieceName))
    return {
      kind: "pieces",
      n: grams !== null && pieceG ? grams / pieceG : amount,
      word: null,
      each: pieceG,
    };
  const word =
    packWord(sized(food)) ?? pieceName ?? (pieceG && packG ? "pack" : null);
  const each = pieceName ? pieceG : packG;
  // Without the size of a pack "½ pack" is all there is to say.
  const said =
    unit === "pack" || unit === "piece"
      ? amount
      : ({ full: 1, half: 0.5 }[level ?? ""] ?? null);
  const isWeighed =
    grams !== null ||
    packG !== null ||
    isSoldByVolume(sized(food)) ||
    food.aisle === "meat_fish" ||
    food.aisle === "produce";
  if (
    (word && each !== null) ||
    (grams === null && (word || said !== null || !isWeighed))
  )
    return {
      kind: "packs",
      n: grams !== null && each !== null ? grams / each : said,
      word,
      each,
    };
  return { kind: "size", n: grams, word: null, each: null };
}
function textOf(row: StockRow, { kind, word }: Measured, n: number): string {
  if (kind === "size")
    return sizeText({ ...sized(row.food), packG: packOf(row) }, n);
  // Rounded up like in Shopping.
  if (kind === "pieces")
    return n < 0.5 ? "low" : String(Math.max(1, Math.ceil(n - 0.05)));
  return n < 0.3
    ? "low"
    : countText(
        n < 0.75 ? 0.5 : Math.round(n), // "1½ loaves" does not fit the column
        word ?? "pack",
      );
}

/** The left column: "½ gal", "2 cans", "12", "low". Empty = it is there and nobody knows how much: the row asks. */
export function amountText(row: StockRow): string {
  const { state, isLow } = row;
  if (!state || state.amount === 0) return "";
  if (state.level === "low" || isUsedUp(row)) return "low";
  const how = measured(row);
  if (how.n === null) return "";
  return isLow && how.kind !== "pieces" ? "low" : textOf(row, how, how.n);
}

/** One line of the list: "1" and "Lemon", "2" and "Lemons", "2 cans" and "Black beans", "2" and "bunches of cilantro". */
export function rowText(row: StockRow): { amount: string; name: string } {
  const amount = amountText(row);
  const { name } = row.food;
  return inRow(amount, amount === "1" ? nameOfOne(name) : name);
}

/** The same for an amount that is not saved yet, in the review of the photos. */
export function wordsFor(
  food: FoodInfo,
  a: StockAmount,
): { amount: string; name: string } {
  const row: StockRow = {
    food,
    location: "fridge",
    isLow: false,
    isStale: false,
    state: {
      amount: a.amount,
      unit: a.unit,
      level: a.level,
      pack_g: a.packG,
      is_rough: a.isRough,
      at_least_g: null,
      needs_check: false,
      last_seen_at: "",
      counted_at: "",
    },
  };
  return rowText(row);
}

/* ---------- the sheet ---------- */

export type Choice = { text: string; amount: StockAmount };

const stock = (a: Partial<StockAmount>): StockAmount => ({
  amount: null,
  unit: null,
  level: null,
  packG: null,
  isRough: false,
  ...a,
});
const NONE: Choice = {
  text: "Almost none",
  amount: stock({ level: "low", isRough: true }),
};
const GONE: Choice = { text: "Gone", amount: stock({ amount: 0, unit: "g" }) };

/** What is usual for this food, most first. */
function usual(row: StockRow, { kind, word, each }: Measured): number[] {
  const { food } = row;
  const packG = packOf(row);
  if (kind === "pieces") {
    const inPack = packG && each ? Math.round(packG / each) : 1;
    if (inPack > 1)
      return [
        2 * inPack,
        inPack,
        Math.ceil(inPack / 2),
        Math.max(1, Math.round(inPack / 6)),
      ];
    return each && each >= 500 ? [3, 2, 1] : [6, 4, 2, 1];
  }
  if (kind === "packs") return word === "can" ? [4, 3, 2, 1] : [2, 1, 0.5];
  if (packG !== null) return [2 * packG, packG, packG / 2];
  if (isSoldByVolume(sized(food)))
    return [ML.gal, ML.gal / 2, ML.qt].map(
      (ml) => ml * (densityOf(sized(food)) ?? 1),
    );
  return food.aisle === "meat_fish"
    ? [3 * LB, 2 * LB, LB, LB / 2]
    : [2 * LB, LB, LB / 2];
}
/** Pieces, cans and loaves are counted, the rest is looked at: a guess. */
function saved({ kind, word, each }: Measured, n: number): StockAmount {
  if (kind === "pieces") return stock({ amount: n, unit: "piece" });
  if (kind === "size")
    return stock({ amount: oneDecimal(n), unit: "g", isRough: true });
  const isRough = word === null || n < 1;
  return each === null
    ? stock({ amount: n, unit: "pack", isRough })
    : stock({ amount: oneDecimal(n * each), unit: "g", isRough });
}

/** At most five answers, made from the pack or the piece, and the one that is true now. */
export function choicesFor(row: StockRow): {
  choices: Choice[];
  /** The text of the true one. */
  checked: string | null;
} {
  const { state } = row;
  const how = measured(row);
  const { kind, n } = how;
  const now = amountText(row);
  const isLow = now === "low";
  const sizes = usual(row, how).map((size) => ({
    size,
    text: textOf(row, how, size),
    amount: saved(how, size),
  }));
  // Two, one and half a pack of 10 g are all "1 oz". Then one is meant.
  let shown = sizes.filter(
    ({ text }, i) =>
      i === 1 ||
      !sizes.some((other, j) => other.text === text && (j === 1 || j < i)),
  );
  const room = isLow || shown.length <= 3 ? 3 : 4;
  if (now && !isLow && n !== null) {
    // Tapped, it stays exactly what it is; now somebody has said it.
    const same = {
      size: n,
      text: now,
      amount: stock({
        ...(state?.amount != null
          ? {
              amount: state.amount,
              unit: StockAmount.shape.unit.parse(state.unit),
            }
          : saved(how, n)),
        isRough: kind === "size" ? (state?.is_rough ?? true) : false,
      }),
    };
    shown = [...shown.filter(({ text }) => text !== now), same].sort(
      (a, b) => b.size - a.size,
    );
    if (shown.length > room)
      shown = shown[0] === same ? shown.slice(0, room) : shown.slice(1);
  }
  if (shown.length > room) shown = shown.slice(1);
  const choices = [
    ...shown.map(({ text, amount }) => ({ text, amount })),
    ...(room === 3 ? [NONE] : []),
    GONE,
  ];
  return {
    choices,
    checked: isLow ? NONE.text : state?.amount === 0 ? GONE.text : now || null,
  };
}

/* ---------- typed ---------- */

const START = new RegExp(
  `^(${NUMBER}|half an?|an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?![\\p{L}\\d])\\s*(.*)$|^(${NUMBER})(.*)$`,
  "iu",
);
const WORDS: [RegExp, "pack" | "piece" | "dozen" | keyof typeof ML][] = [
  [/^(gal|gallons?)$/, "gal"],
  [/^(qts?|quarts?)$/, "qt"],
  [/^(fl\.? ?oz|fluid ounces?)$/, "floz"],
  [
    /^(packs?|packages?|packets?|pk|bags?|box(es)?|jars?|bottles?|cartons?|tubs?|cans?|tins?|loaf|loaves|bunch(es)?|heads?)$/,
    "pack",
  ],
  [/^dozen$/, "dozen"],
  [/^pieces?$/, "piece"],
];

/** "1.5 lb", "500 g", "½ gal", "2 cans", "6", "6 eggs". null = not an amount of this food. */
export function readAmount(text: string, row: StockRow): StockAmount | null {
  const { food } = row;
  const found = START.exec(text.trim().replace(/\s+/g, " "));
  if (!found) return null;
  const n = parseNumber(found[1] ?? found[3] ?? "");
  if (!Number.isFinite(n) || n < 0) return null;
  if (n === 0) return GONE.amount;
  // "2 cans black beans" says the name once more.
  const words = (found[2] ?? found[4] ?? "")
    .toLowerCase()
    .replace(/\.$|\.(?= )/g, "")
    .replace(/^of /, "")
    .split(" ")
    .filter(Boolean);
  const isName = (rest: string[]) => {
    const name = rest.filter((word) => word !== "of").join(" ");
    return (
      name === "" ||
      nameKey(name) === nameKey(food.name) ||
      nameKey(`canned ${name}`) === nameKey(food.name)
    );
  };
  const grams = (g: number | null | undefined) =>
    g && g <= 100_000
      ? stock({ amount: Math.max(0.1, oneDecimal(g)), unit: "g" })
      : null;
  const how = measured(row);
  const counted = (count: number, as = how) =>
    count <= 1000 ? { ...saved(as, count), isRough: false } : null;

  if (isName(words))
    return how.kind === "pieces" || how.word ? counted(n) : null; // "2" of the milk: gallons or cartons?
  const long = words.slice(0, 2).join(" ");
  const unit = /^(fl oz|fluid ounces?)$/.test(long) ? long : (words[0] ?? "");
  if (!isName(words.slice(unit === long && words.length > 1 ? 2 : 1)))
    return null;
  const density = densityOf(sized(food));
  const word = WORDS.find(([known]) => known.test(unit))?.[1];
  if (word === "pack") {
    const each = packOf(row) ?? how.each;
    return counted(n, { ...how, kind: "packs", each });
  }
  if (word === "piece" || word === "dozen")
    return counted(
      word === "dozen" ? 12 * n : n,
      how.kind === "packs" && how.word ? how : { ...how, kind: "pieces" },
    );
  if (word) return grams(density && n * ML[word] * density);
  const known = unitOf(unit);
  if (!known) return null;
  // "16 oz" of milk are fluid ounces.
  if (known === "oz" && density !== null && isSoldByVolume(sized(food)))
    return grams(n * ML.floz * density);
  return grams(
    toGrams(n, known, { measures: [], densityGPerMl: density })?.grams,
  );
}
