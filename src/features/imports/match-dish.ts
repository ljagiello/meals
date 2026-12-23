// Typed words -> a dish in the table of prepared foods. Pure. No match is better than a wrong one: then the person's normal meal counts.
import { z } from "zod";
import type { Portion } from "./ai/estimate-meal";
import { nameWords } from "./alias";
import type { TypedFood } from "./typed-meal";

export const Dish = z.object({
  name: z.string(),
  /** Per 100 g. */
  kcal: z.number(),
  protein_g: z.number(),
  /** medium = what one person usually gets, always there. piece = one of several, like a nugget or a slice. */
  measures: z.array(z.object({ unit: z.string(), grams: z.number() })),
});
export type Dish = z.infer<typeof Dish>;

/** Short names, and dishes that are much the same whatever is on them: the last word decides. */
export const KINDS: Record<string, string> = {
  hamburger: "Hamburger",
  burger: "Hamburger",
  cheeseburger: "Cheeseburger",
  pizza: "Cheese pizza, restaurant",
  taco: "Taco",
  burrito: "Burrito",
  quesadilla: "Cheese quesadilla",
  enchilada: "Beef enchilada",
  lasagna: "Lasagna with meat",
  fry: "French fries, restaurant",
  nugget: "Chicken nuggets, fast food",
  tender: "Chicken tenders or strips, restaurant",
  wing: "Chicken wings, plain, restaurant",
  hotdog: "Hot dog in a bun",
  sandwich: "Turkey and cheese sandwich or sub, restaurant",
  sub: "Turkey and cheese sandwich or sub, restaurant",
  dumpling: "Fried wontons, dumplings or pot stickers",
  wonton: "Fried wontons, dumplings or pot stickers",
  gyoza: "Fried wontons, dumplings or pot stickers",
  sticker: "Fried wontons, dumplings or pot stickers",
  sushi: "California roll (sushi)",
  ramen: "Ramen bowl",
  pho: "Pho with meat",
  donut: "Yeast donut (doughnut)",
  doughnut: "Yeast donut (doughnut)",
  meatloaf: "Meat loaf",
  omelet: "Omelet or scrambled eggs",
  pancake: "Pancakes, restaurant",
  waffle: "Waffle, restaurant",
};

/** How it is served, not what it is. */
const SERVED = new Set(
  "with without on in from at my some for plate order side serving portion slice piece pc cup scoop handful stack short fast food restaurant takeout homemade style hot spicy crispy loaded classic house special".split(
    " ",
  ),
);
const wordsOf = (name: string) =>
  nameWords(name).filter((word) => !SERVED.has(word));

/** How people type on a phone: "burrito bowl w chicken no beans". What is not on it does not say what it is. */
const spelledOut = (name: string) =>
  name
    .replace(/\bw\/o\b/gi, "without")
    .replace(/\bw(?:\/|\b)\s*/gi, "with ")
    .replace(/\s(?:n|'n'|’n’)\s/gi, " and ")
    .replace(/\bchoc\b/gi, "chocolate")
    .replace(/\bdbl\b/gi, "double")
    .replace(/\bparm\b/gi, "parmesan")
    .replace(/\bhot dog/gi, "hotdog")
    .replace(/\bgrilled cheese\b(?! \w)/gi, "grilled cheese sandwich")
    .replace(/\bom[ea]?l[ea]?t+e?(s?)\b/gi, "omelet$1")
    .replace(/\bveg(?:gie)?\b(?! burger)/gi, "vegetable")
    .replace(/\bguac\b/gi, "guacamole")
    .replace(/\beggs? (?:over|sunny)\b.*/gi, "fried egg")
    .replace(/\s+(?:no|without|hold the|minus)\s+\w+/gi, "");

/** A letter forgotten, doubled or two of them swapped: "chiken", "ceasar". Another letter can be another food: popper, pepper. */
function isTypoOf(typed: string, word: string): boolean {
  const [short, long] =
    typed.length < word.length ? [typed, word] : [word, typed];
  if (short.length < 5 || typed[0] !== word[0]) return false;
  let at = 0;
  while (at < short.length && short[at] === long[at]) at++;
  if (long.length === short.length + 1)
    return short.slice(at) === long.slice(at + 1);
  return (
    long.length === short.length &&
    short[at] === long[at + 1] &&
    short[at + 1] === long[at] &&
    short.slice(at + 2) === long.slice(at + 2)
  );
}

/** "Chicken tenders or strips, restaurant" is a tender or a strip; "Mac and cheese" is not a cheese. */
function isAbout(dish: string, typed: Set<string>): boolean {
  const [start = ""] = dish.split(/,| \(| with | without | on | in /);
  const alternatives = start.split(" or ");
  return alternatives.some((part, i) => {
    const words = nameWords(part);
    const last = words.at(-1);
    if (last === undefined || !typed.has(last)) return false;
    // "Beef or pork fajita": beef alone is no fajita.
    if (words.length === 1 && i < alternatives.length - 1)
      return Object.hasOwn(KINDS, last);
    const pair = /^(.+) and \w+$/.exec(part)?.[1];
    return pair === undefined || nameWords(pair).every((w) => typed.has(w));
  });
}

/** Alone they say too little: "toast" is no French toast, "salad" no potato salad. */
const NOT_ALONE = new Set(
  "toast dog roll wrap bread rice salad soup bowl bar pasta".split(" "),
);
/** The same dish from another place: "Mac and cheese (macaroni), restaurant". */
const startOf = (dish: Dish) => dish.name.split(/,| \(/)[0];
/** kcal of what one person usually gets. */
const helping = (dish: Dish) =>
  (dish.kcal * (dish.measures.find((m) => m.unit === "medium")?.grams ?? 100)) /
  100;
const isSecondChoice = (name: string) =>
  /school lunch|frozen|small|Manhattan/.test(name) ? 1 : 0;

export function findDish(all: Dish[], typedName: string): Dish | null {
  const name = spelledOut(typedName);
  // Nobody eats a salad as the table has it, without dressing: the numbers would be far too low.
  const dishes = all.filter((dish) => !/without dressing/.test(dish.name));
  const known = new Set(dishes.flatMap((dish) => nameWords(dish.name)));
  const words = wordsOf(name).map((word) => {
    if (known.has(word) || Object.hasOwn(KINDS, word)) return word;
    const meant = [...known, ...Object.keys(KINDS)].filter((other) =>
      isTypoOf(word, other),
    );
    return new Set(meant).size === 1 ? (meant[0] ?? word) : word;
  });
  const typed = new Set(words);
  if (typed.size === 0) return null;
  const kindOf = (word: string | undefined) => {
    const kind = Object.hasOwn(KINDS, word ?? "") ? KINDS[word ?? ""] : null;
    return (
      dishes.find((dish) =>
        kind
          ? dish.name === kind
          : // "garlic naan" is a naan.
            word !== undefined && nameWords(dish.name).join(" ") === word,
      ) ?? null
    );
  };
  const [only] = words;
  if (words.length === 1 && kindOf(only)) return kindOf(only);
  if (words.length === 1 && NOT_ALONE.has(only ?? "")) return null;
  const best = dishes
    .filter((dish) => {
      const has = new Set(nameWords(dish.name));
      return words.every((word) => has.has(word)) && isAbout(dish.name, typed);
    })
    .map((dish) => ({
      dish,
      more: wordsOf(dish.name).filter((word) => !typed.has(word)).length,
    }))
    .toSorted(
      (a, b) =>
        isSecondChoice(a.dish.name) - isSecondChoice(b.dish.name) ||
        a.more - b.more ||
        a.dish.name.localeCompare(b.dish.name),
    );
  const [first, second] = best;
  // "chips" can be two foods. That matters only when one helping of them is not much the same.
  if (
    first &&
    second?.more === first.more &&
    startOf(first.dish) !== startOf(second.dish)
  ) {
    const [low = 0, high = 0] = [first.dish, second.dish]
      .map(helping)
      .toSorted((a, b) => a - b);
    if (high > low * 1.4) return null;
  }
  if (first) return first.dish;
  // "ice cream sandwich" is none.
  if (typed.has("cream")) return null;
  const [start = ""] = name.split(/,| \(| with | on | in | from /i);
  return kindOf(words[wordsOf(start).length - 1]);
}

/** "Tacos" and "chicken fajitas" do not say how many, and the table has one of them. The normal meal is nearer than one taco. */
function isHowManyOpen({ name, count, size }: TypedFood, dish: Dish) {
  const [what = ""] = name.toLowerCase().split(/,| \(| with | on | in | from /);
  const many = /[a-z]+s$/.exec(what.trim())?.[0];
  const [one] = nameWords(many ?? "");
  const start =
    startOf(dish)
      ?.toLowerCase()
      .split(/[^a-z]+/) ?? [];
  return (
    count === 1 &&
    size === "not_said" &&
    many !== undefined &&
    one !== undefined &&
    one !== many &&
    start.some((word) => word.endsWith(one))
  );
}

/** One of this food, in the three sizes. */
export function portionOf(dishes: Dish[], food: TypedFood): Portion | null {
  const dish = findDish(dishes, food.name);
  if (!dish || isHowManyOpen(food, dish)) return null;
  const size = (unit: string) => {
    const grams = dish.measures.find((m) => m.unit === unit)?.grams;
    return grams === undefined
      ? null
      : {
          kcal: (dish.kcal * grams) / 100,
          proteinG: (dish.protein_g * grams) / 100,
        };
  };
  // "2 California rolls" are two whole rolls, "8 California rolls" are pieces.
  const isWhole = /roll \(sushi\)/.test(dish.name) && food.count <= 3;
  // The usual omelet is made of two eggs, and "3 scrambled eggs" are three eggs, not three omelets.
  const usual = size("medium");
  const isEggs =
    /^Omelet or scrambled/.test(dish.name) &&
    !/\bom[ea]?l[ea]?t/i.test(food.name) &&
    (food.count > 1 ? /\beggs?\b/i : /\bscrambled egg\b/i).test(food.name);
  if (isEggs && usual)
    return {
      small: null,
      medium: { kcal: usual.kcal / 2, proteinG: usual.proteinG / 2 },
      large: null,
    };
  const piece =
    /\b(slices?|pieces?)\b/i.test(food.name) || (food.count > 1 && !isWhole)
      ? size("piece")
      : null;
  if (piece) return { small: null, medium: piece, large: null };
  return usual && { small: size("small"), medium: usual, large: size("large") };
}

const COUNTS: Record<string, number> = {
  half: 0.5,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
};
/** Dishes with "and" in their name. */
const PAIRS =
  /\b(mac|macaroni|ham|turkey|beans?|sweet|beef|chicken|rice|peanut butter|eggs?|fish) and (cheese|rice|beans?|sour|broc+oli|dumplings|jelly|chips)\b/gi;

/** Typed words -> foods without AI: "2 tacos, large fries and a coke". */
export function splitMeal(text: string): TypedFood[] {
  return text
    .replace(/\bw\/(?!o\b)\s*|\bw\s+/gi, "with ")
    .replace(/\s(?:n|'n'|’n’)\s/gi, " and ")
    .replace(/\bmed\b\.?/gi, "medium")
    .replace(/\blg\b\.?/gi, "large")
    .replace(/\bsm\b\.?/gi, "small")
    .replace(PAIRS, "$1~$2")
    .split(
      /[,;+&\n]| and | with (?=(?:a |an |some |small |large )*(?:fries|chips|salad|soup|coleslaw|(?:\w+ )?rice|naan|pita|(?:mashed |baked )?potato(?:e?s)?|carrots|broccoli|vegetables|veggies)\b)/i,
    )
    .flatMap((part): TypedFood[] => {
      // "6 in turkey sub", "12 oz steak": a length or a weight is no count.
      let name = part
        .replaceAll("~", " and ")
        .trim()
        .replace(
          /^[\d./½¼¾]+[\s-]*(?:in|inch|oz|ounces?|lbs?|pounds?|g)\b\.?\s*/i,
          "",
        )
        .replace(/^\d{1,2}\s*["″”]\s*/, "");
      let count = 1;
      const number =
        /^(\d{1,2}(?:[.,]\d)?|half|one|two|three|four|five|six)(?:\s*x)?\s+(?:an? )?/i.exec(
          name,
        );
      const behind =
        /\s+(?:(?:x\s?|like |about |~)(\d{1,2})|(\d{1,2})\s?(?:pcs?|pieces?))$/i.exec(
          name,
        ); // "walking taco x2"
      if (number?.[1]) {
        const word = number[1].toLowerCase();
        count = COUNTS[word] ?? Number(word.replace(",", "."));
        name = name.slice(number[0].length);
      } else if (behind) {
        count = Number(behind[1] ?? behind[2]);
        name = name.slice(0, behind.index);
      }
      const said = /\b(small|medium|large|big)\b/i.exec(name)?.[1];
      const size = said?.toLowerCase().replace("big", "large");
      name = name
        .replace(/\b(small|medium|large|big)\b/i, "")
        .replace(/^\s*(an?|the|some|my)\s+/i, "")
        .replace(/\s+/g, " ")
        .trim();
      if (name === "" || count === 0) return [];
      return [
        {
          name,
          count,
          size:
            size === "small" || size === "medium" || size === "large"
              ? size
              : "not_said",
        },
      ];
    });
}
