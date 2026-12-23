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
  donut: "Doughnut, yeast (glazed)",
  doughnut: "Doughnut, yeast (glazed)",
  meatloaf: "Meat loaf",
  pancake: "Pancakes, restaurant",
  waffle: "Waffle, restaurant",
};

/** How it is served, not what it is. */
const SERVED = new Set(
  "with without on in from at my some for plate order side serving portion slice piece fast food restaurant takeout homemade style hot spicy crispy loaded classic house special".split(
    " ",
  ),
);
const wordsOf = (name: string) =>
  nameWords(name).filter((word) => !SERVED.has(word));

/** "Chicken tenders or strips, restaurant" is a tender or a strip; "Mac and cheese" is not a cheese. */
function isAbout(dish: string, typed: Set<string>): boolean {
  const [start = ""] = dish.split(/,| \(| with | without | on | in /);
  const alternatives = start.split(" or ");
  return alternatives.some((part, i) => {
    const words = nameWords(part);
    const last = words.at(-1);
    if (last === undefined || !typed.has(last)) return false;
    // "Beef or pork fajita": beef alone is no fajita.
    if (words.length === 1 && i < alternatives.length - 1) return false;
    const pair = /^(.+) and \w+$/.exec(part)?.[1];
    return pair === undefined || nameWords(pair).every((w) => typed.has(w));
  });
}

const isSecondChoice = (name: string) =>
  /school lunch|frozen|small/.test(name) ? 1 : 0;

export function findDish(dishes: Dish[], name: string): Dish | null {
  const words = wordsOf(name);
  const typed = new Set(words);
  if (typed.size === 0) return null;
  const kindOf = (word: string | undefined) => {
    const kind = Object.hasOwn(KINDS, word ?? "") ? KINDS[word ?? ""] : null;
    return dishes.find((dish) => dish.name === kind) ?? null;
  };
  const [only] = words;
  if (words.length === 1 && kindOf(only)) return kindOf(only);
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
        a.more - b.more ||
        isSecondChoice(a.dish.name) - isSecondChoice(b.dish.name) ||
        a.dish.name.localeCompare(b.dish.name),
    )[0];
  if (best) return best.dish;
  // "ice cream sandwich" is none.
  if (typed.has("cream")) return null;
  const [start = ""] = name.split(/,| \(| with | on | in | from /i);
  return kindOf(wordsOf(start).at(-1));
}

/** One of this food, in the three sizes. */
export function portionOf(dishes: Dish[], food: TypedFood): Portion | null {
  const dish = findDish(dishes, food.name);
  if (!dish) return null;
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
  const piece =
    /\b(slices?|pieces?)\b/i.test(food.name) || (food.count > 1 && !isWhole)
      ? size("piece")
      : null;
  if (piece) return { small: null, medium: piece, large: null };
  const medium = size("medium");
  return medium && { small: size("small"), medium, large: size("large") };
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
  /\b(mac|macaroni|ham|turkey|beans?|sweet|beef|chicken|rice|peanut butter) and (cheese|rice|beans?|sour|broccoli|dumplings|jelly)\b/gi;

/** Typed words -> foods without AI: "2 tacos, large fries and a coke". */
export function splitMeal(text: string): TypedFood[] {
  return text
    .replace(PAIRS, "$1~$2")
    .split(
      /[,;+&\n]| and | with (?=(?:a |an |some |small |large )*(?:fries|chips|salad|soup|coleslaw)\b)/i,
    )
    .flatMap((part): TypedFood[] => {
      let name = part.replaceAll("~", " and ").trim();
      let count = 1;
      const number =
        /^(\d{1,2}(?:[.,]\d)?|half|one|two|three|four|five|six)(?:\s*x)?\s+(?:an? )?/i.exec(
          name,
        );
      if (number?.[1]) {
        const word = number[1].toLowerCase();
        count = COUNTS[word] ?? Number(word.replace(",", "."));
        name = name.slice(number[0].length);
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
