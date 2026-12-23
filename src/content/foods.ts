// The everyday foods a new household starts with. Calories and the rest come from USDA FoodData Central (usda.ts), by fdc id.
//
// Where the other numbers come from:
//   measures  USDA's own household portions, as grams of the part that is eaten.
//   guess     the same, but USDA lists no such portion: my estimate, saved as "estimate".
//   cooked    grams after cooking per gram before. Meat: "USDA Table of Cooking Yields for Meat and Poultry" (2014), marked (T).
//             Grain: calories per 100 g dry divided by calories per 100 g cooked in USDA's data, marked (C). The rest is my estimate.
//   usable    the share left after peeling, coring or draining: my estimate. Recipes and macros mean this part.
//   pack      a common US pack: my estimate. The app learns the real one when somebody buys it. Fresh meat, fish and loose vegetables
//             have none, because the shop sells them by weight or by the piece.
//   side      one helping of a food that goes with any meal. The planner may add it to a plate.
import type { Aisle, FoodGroup, Location, Measure } from "../domain/drafts.ts";

type MeasureUnit = Measure["unit"];
type Food = {
  /** As on a shopping list: short, and one or many as people buy it. */
  name: string;
  fdc: number;
  measures?: Partial<Record<MeasureUnit, number>>;
  guess?: Partial<Record<MeasureUnit, number>>;
  pack?: number;
  /** Bought one at a time, though no recipe counts it that way: a head of garlic, a bunch of parsley. Grams, my estimate. */
  one?: number;
  usable?: number;
  cooked?: number;
  /** Grams per ml: for things sold by volume. */
  density?: number;
  side?: number;
  group?: FoodGroup;
  location?: Location;
  /** Tap water: in recipes, never on a list. */
  free?: true;
};
export type StarterFood = Food & {
  aisle: Aisle;
  group: FoodGroup;
  location: Location;
};

/** Foods that stand together in the shop and at home. A food can still say something else for itself. */
const shelf = <Key extends string>(
  aisle: Aisle,
  group: FoodGroup,
  location: Location,
  foods: Record<Key, Food>,
): Record<Key, StarterFood> => {
  const out = {} as Record<Key, StarterFood>;
  for (const key in foods) out[key] = { aisle, group, location, ...foods[key] };
  return out;
};

// biome-ignore format: a table, one food per line
export const FOODS = {
  ...shelf("produce", "vegetable", "fridge", {
    broccoli: { name: "Broccoli", fdc: 170379, measures: { cup: 91 }, usable: 0.8, cooked: 0.95 },
    cauliflower: { name: "Cauliflower", fdc: 169986, measures: { piece: 588, cup: 107 }, usable: 0.6, cooked: 0.9 },
    carrots: { name: "Carrots", fdc: 170393, measures: { piece: 61, cup: 128 }, usable: 0.9, cooked: 0.9 },
    greenOnions: { name: "Green onions", fdc: 170005, measures: { piece: 15, cup: 100, tbsp: 6 }, usable: 0.95 },
    cucumber: { name: "Cucumbers", fdc: 168409, measures: { piece: 301, cup: 104 }, usable: 0.97 },
    zucchini: { name: "Zucchini", fdc: 169291, measures: { piece: 196, cup: 124 }, usable: 0.95, cooked: 0.85 },
    spinach: { name: "Baby spinach", fdc: 168462, measures: { cup: 30 }, pack: 142, cooked: 0.8 },
    romaine: { name: "Romaine hearts", fdc: 169247, measures: { cup: 47 }, pack: 510, usable: 0.94 },
    cabbage: { name: "Green cabbage", fdc: 169975, measures: { piece: 908, cup: 89 }, usable: 0.85, cooked: 0.85 },
    kale: { name: "Kale", fdc: 168421, measures: { cup: 21 }, pack: 227, usable: 0.75, cooked: 0.8 },
    redPeppers: { name: "Red bell peppers", fdc: 170108, measures: { piece: 119, cup: 149 }, usable: 0.82, cooked: 0.85 },
    greenPeppers: { name: "Green bell peppers", fdc: 170427, measures: { piece: 119, cup: 149 }, usable: 0.82, cooked: 0.85 },
    mushrooms: { name: "Mushrooms", fdc: 169251, measures: { cup: 70 }, pack: 227, usable: 0.97, cooked: 0.6 },
    celery: { name: "Celery", fdc: 169988, measures: { piece: 40, cup: 101 }, one: 454, usable: 0.89, cooked: 0.95 },
    asparagus: { name: "Asparagus", fdc: 168389, measures: { cup: 134 }, pack: 454, usable: 0.65, cooked: 0.9 },
    greenBeans: { name: "Green beans", fdc: 169961, measures: { cup: 100 }, pack: 340, usable: 0.9, cooked: 0.95 },
    radishes: { name: "Radishes", fdc: 169276, measures: { cup: 116 }, pack: 170, usable: 0.9 },
    ginger: { name: "Ginger", fdc: 169231, measures: { tsp: 2 }, guess: { piece: 10 }, one: 60, usable: 0.9 },
    parsley: { name: "Parsley", fdc: 170416, measures: { piece: 1, tbsp: 3.8, cup: 60 }, one: 60, usable: 0.9 },
    cilantro: { name: "Cilantro", fdc: 169997, measures: { piece: 2.2, cup: 16 }, one: 60, usable: 0.9 },
    dill: { name: "Dill", fdc: 172233, measures: { piece: 0.2, cup: 8.9 }, one: 20, usable: 0.9 },
    basil: { name: "Basil", fdc: 172232, measures: { piece: 0.5, tbsp: 2.65 }, one: 20, usable: 0.9 },
    chives: { name: "Chives", fdc: 169994, measures: { tbsp: 3 }, one: 20 },
    cookedBeets: { name: "Cooked beets", fdc: 169966, pack: 227 },
  }),
  ...shelf("produce", "vegetable", "cupboard", {
    onions: { name: "Onions", fdc: 170000, measures: { piece: 110, cup: 160 }, usable: 0.9, cooked: 0.8 },
    redOnion: { name: "Red onions", fdc: 170000, measures: { piece: 110, cup: 160 }, usable: 0.9, cooked: 0.8 },
    garlic: { name: "Garlic", fdc: 169230, measures: { clove: 3, piece: 3 }, one: 50, usable: 0.87 },
    tomatoes: { name: "Tomatoes", fdc: 170457, measures: { piece: 123, cup: 180 }, usable: 0.95 },
    cherryTomatoes: { name: "Cherry tomatoes", fdc: 170457, measures: { cup: 149 }, pack: 283 },
    potatoes: { name: "Potatoes", fdc: 170026, measures: { piece: 213 }, usable: 0.85, cooked: 0.9 },
    sweetPotatoes: { name: "Sweet potatoes", fdc: 168482, measures: { piece: 130 }, usable: 0.85, cooked: 0.85 },
    avocado: { name: "Avocados", fdc: 171705, measures: { piece: 201 }, usable: 0.74, group: "fruit" },
  }),
  ...shelf("produce", "fruit", "fridge", {
    apples: { name: "Apples", fdc: 171688, measures: { piece: 182 }, usable: 0.9, side: 182 },
    lemon: { name: "Lemons", fdc: 167746, measures: { piece: 58 }, usable: 0.6 },
    lime: { name: "Limes", fdc: 168155, measures: { piece: 67 }, usable: 0.6 },
    strawberries: { name: "Strawberries", fdc: 167762, measures: { cup: 152 }, pack: 454, usable: 0.94 },
    blueberries: { name: "Blueberries", fdc: 171711, measures: { cup: 148 }, pack: 340 },
    grapes: { name: "Grapes", fdc: 174683, measures: { cup: 151 }, pack: 907 },
  }),
  ...shelf("produce", "fruit", "cupboard", {
    bananas: { name: "Bananas", fdc: 173944, measures: { piece: 118 }, usable: 0.64, side: 118 },
    oranges: { name: "Oranges", fdc: 169097, measures: { piece: 131 }, usable: 0.73, side: 131 },
    pears: { name: "Pears", fdc: 169118, measures: { piece: 178 }, usable: 0.9 },
    pineapple: { name: "Pineapples", fdc: 169124, measures: { piece: 905, cup: 165 }, usable: 0.51 },
  }),
  ...shelf("meat_fish", "poultry", "fridge", {
    chickenBreast: { name: "Chicken breast", fdc: 171077, cooked: 0.72 }, // (T) roasted
    chickenThighs: { name: "Chicken thighs", fdc: 173627, cooked: 0.69 }, // (T) roasted; boneless, skinless
    groundTurkey: { name: "Ground turkey", fdc: 172850, pack: 454, cooked: 0.72 },
    turkeySlices: { name: "Sliced turkey breast", fdc: 172941, pack: 227 },
    turkeyKielbasa: { name: "Turkey kielbasa", fdc: 174607, pack: 369, cooked: 0.9 },
    chickenSausage: { name: "Chicken sausage", fdc: 173880, pack: 340, cooked: 0.9 },
  }),
  ...shelf("meat_fish", "beef", "fridge", {
    groundBeef: { name: "Ground beef", fdc: 174030, cooked: 0.69 }, // (T) crumbles, 90% lean
    sirloin: { name: "Sirloin steak", fdc: 174763, cooked: 0.8 }, // (T) broiled
    stewBeef: { name: "Beef stew meat", fdc: 171206, cooked: 0.65 },
  }),
  ...shelf("meat_fish", "pork", "fridge", {
    porkTenderloin: { name: "Pork tenderloin", fdc: 168249, cooked: 0.8 }, // (T) roasted
    porkChops: { name: "Boneless pork chops", fdc: 168263, cooked: 0.77 }, // (T) top loin, pan-fried
    groundPork: { name: "Ground pork", fdc: 167902, cooked: 0.67 }, // (T) crumbles, 10 to 27% fat
    ham: { name: "Sliced ham", fdc: 173863, pack: 227 },
    bacon: { name: "Bacon", fdc: 168277, pack: 340, cooked: 0.31 }, // (T) pan-fried
  }),
  ...shelf("meat_fish", "fish", "fridge", {
    salmon: { name: "Salmon fillet", fdc: 175167, cooked: 0.8 },
    cod: { name: "Cod fillet", fdc: 171955, cooked: 0.8 },
    tilapia: { name: "Tilapia fillet", fdc: 175176, cooked: 0.8 },
    smokedSalmon: { name: "Smoked salmon", fdc: 171985, pack: 113 },
    shrimp: { name: "Shrimp", fdc: 175179, pack: 454, cooked: 0.8, group: "seafood" },
  }),
  ...shelf("dairy_eggs", "dairy", "fridge", {
    eggs: { name: "Eggs", fdc: 171287, measures: { piece: 50 }, pack: 600, side: 100, group: "eggs" }, // weights without the shell, for the pack too
    milk: { name: "Whole milk", fdc: 171265, measures: { cup: 244, glass: 244 }, pack: 1950, density: 1.03, side: 244 },
    milk2: { name: "2% milk", fdc: 171267, measures: { cup: 244 }, pack: 1950, density: 1.03 },
    greekYogurt: { name: "Greek yogurt", fdc: 170903, guess: { cup: 245 }, pack: 907, side: 200 },
    yogurt: { name: "Plain yogurt", fdc: 171284, measures: { cup: 245 }, pack: 907 },
    kefir: { name: "Kefir", fdc: 170904, measures: { cup: 243 }, pack: 970, density: 1.03 },
    cottageCheese: { name: "Cottage cheese", fdc: 172182, measures: { cup: 226 }, pack: 454, side: 150 },
    cheddar: { name: "Cheddar", fdc: 170899, guess: { cup: 113 }, pack: 227 },
    mozzarella: { name: "Shredded mozzarella", fdc: 170900, measures: { cup: 86 }, pack: 227 },
    parmesan: { name: "Parmesan", fdc: 170848, guess: { tbsp: 5 }, pack: 142 },
    feta: { name: "Feta", fdc: 173420, measures: { cup: 150 }, pack: 170 },
    creamCheese: { name: "Cream cheese", fdc: 173418, measures: { tbsp: 14.5 }, pack: 227 },
    butter: { name: "Butter", fdc: 173410, measures: { tbsp: 14.2 }, pack: 454 },
    sourCream: { name: "Sour cream", fdc: 171257, measures: { tbsp: 12 }, pack: 454 },
    cream: { name: "Heavy cream", fdc: 170859, measures: { cup: 238 }, pack: 476, density: 1.01 },
  }),
  ...shelf("bakery", "grain", "cupboard", {
    wholeWheatBread: { name: "Whole wheat bread", fdc: 172688, measures: { slice: 32 }, pack: 680, side: 64 },
    whiteBread: { name: "White bread", fdc: 174924, measures: { slice: 29 }, pack: 567 },
    ryeBread: { name: "Rye bread", fdc: 172684, measures: { slice: 32 }, pack: 454 },
    sourdough: { name: "Sourdough bread", fdc: 172675, guess: { slice: 45 }, pack: 680 },
    baguette: { name: "Baguettes", fdc: 172675, guess: { piece: 280 } },
    bagels: { name: "Bagels", fdc: 174899, measures: { piece: 99 }, pack: 570 },
    burgerBuns: { name: "Burger buns", fdc: 172796, measures: { piece: 44 }, pack: 352 },
    flourTortillas: { name: "Flour tortillas", fdc: 175037, measures: { piece: 49 }, pack: 490 },
    cornTortillas: { name: "Corn tortillas", fdc: 175036, measures: { piece: 24 }, pack: 720 },
    pita: { name: "Whole wheat pitas", fdc: 174916, measures: { piece: 64 }, pack: 384 },
  }),
  ...shelf("dry_goods", "grain", "cupboard", {
    rice: { name: "Jasmine rice", fdc: 168877, measures: { cup: 185 }, pack: 907, cooked: 2.8 }, // (C)
    brownRice: { name: "Brown rice", fdc: 169703, measures: { cup: 185 }, pack: 907, cooked: 3 }, // (C)
    pasta: { name: "Pasta", fdc: 169736, guess: { cup: 100 }, pack: 454, cooked: 2.35 }, // (C)
    spaghetti: { name: "Spaghetti", fdc: 169736, pack: 454, cooked: 2.35 }, // (C)
    wholeWheatSpaghetti: { name: "Whole wheat spaghetti", fdc: 169738, pack: 454, cooked: 2.4 },
    eggNoodles: { name: "Egg noodles", fdc: 169731, pack: 340, cooked: 2.8 }, // (C)
    riceNoodles: { name: "Rice noodles", fdc: 169742, pack: 227, cooked: 3.4 }, // (C)
    oats: { name: "Rolled oats", fdc: 173904, measures: { cup: 81 }, pack: 1190 }, // cooked in a liquid that the recipe lists
    quinoa: { name: "Quinoa", fdc: 168874, measures: { cup: 170 }, pack: 454, cooked: 3.1 }, // (C)
    barley: { name: "Pearl barley", fdc: 170284, measures: { cup: 200 }, pack: 454, cooked: 2.9 }, // (C)
    buckwheat: { name: "Buckwheat (kasha)", fdc: 170685, measures: { cup: 164 }, pack: 368, cooked: 3.7 }, // (C)
    flour: { name: "Flour", fdc: 168936, measures: { cup: 125 }, pack: 2270 },
    breadcrumbs: { name: "Breadcrumbs", fdc: 174928, measures: { cup: 108 }, pack: 425 },
    cornstarch: { name: "Cornstarch", fdc: 169698, measures: { cup: 128 }, pack: 454 },
  }),
  ...shelf("dry_goods", "legumes", "cupboard", {
    redLentils: { name: "Red lentils", fdc: 174284, measures: { cup: 192 }, pack: 454, cooked: 3 }, // (C)
    brownLentils: { name: "Brown lentils", fdc: 172420, measures: { cup: 192 }, pack: 454, cooked: 3 }, // (C)
  }),
  ...shelf("dry_goods", "other", "cupboard", {
    walnuts: { name: "Walnuts", fdc: 170187, measures: { cup: 117 }, pack: 454 },
    almonds: { name: "Almonds", fdc: 170567, measures: { cup: 143 }, pack: 454 },
    peanutButter: { name: "Peanut butter", fdc: 174294, measures: { tbsp: 16 }, pack: 454 },
    sesameSeeds: { name: "Sesame seeds", fdc: 170150, measures: { tbsp: 9 }, pack: 60 },
    raisins: { name: "Raisins", fdc: 168165, measures: { cup: 145 }, pack: 340, group: "fruit" },
    sugar: { name: "Sugar", fdc: 169655, measures: { tsp: 4.2, cup: 200 }, pack: 1810 },
    honey: { name: "Honey", fdc: 169640, measures: { tbsp: 21 }, pack: 454 },
    mapleSyrup: { name: "Maple syrup", fdc: 169661, measures: { tbsp: 20 }, pack: 470 },
    bakingPowder: { name: "Baking powder", fdc: 172804, measures: { tsp: 4.6 }, pack: 230 },
    vanilla: { name: "Vanilla extract", fdc: 173471, measures: { tsp: 4.2 }, pack: 52, density: 0.88 },
  }),
  ...shelf("canned", "legumes", "cupboard", {
    blackBeans: { name: "Canned black beans", fdc: 2644285, guess: { can: 255 }, pack: 425, usable: 0.6 },
    kidneyBeans: { name: "Canned kidney beans", fdc: 175243, guess: { can: 255 }, pack: 425, usable: 0.6 },
    whiteBeans: { name: "Canned white beans", fdc: 2644287, guess: { can: 255 }, pack: 425, usable: 0.6 },
    chickpeas: { name: "Canned chickpeas", fdc: 173801, guess: { can: 255 }, pack: 425, usable: 0.6 },
  }),
  ...shelf("canned", "vegetable", "cupboard", {
    crushedTomatoes: { name: "Canned crushed tomatoes", fdc: 170501, guess: { can: 794 }, pack: 794, cooked: 0.9 },
    dicedTomatoes: { name: "Canned diced tomatoes", fdc: 170051, guess: { can: 411 }, pack: 411, cooked: 0.9 },
    tomatoPaste: { name: "Tomato paste", fdc: 170459, measures: { tbsp: 16 }, pack: 170 },
    olives: { name: "Black olives", fdc: 169094, measures: { tbsp: 8.4 }, pack: 170 },
  }),
  ...shelf("canned", "other", "cupboard", {
    tuna: { name: "Canned tuna", fdc: 173709, guess: { can: 113 }, pack: 142, usable: 0.8, group: "fish" },
    coconutMilk: { name: "Coconut milk", fdc: 170173, guess: { can: 400 }, pack: 400 },
    chickenBroth: { name: "Chicken broth", fdc: 174536, measures: { cup: 249 }, pack: 946, density: 1, cooked: 0.9 },
    vegetableBroth: { name: "Vegetable broth", fdc: 171583, measures: { cup: 221 }, pack: 926, density: 1, cooked: 0.9 },
  }),
  ...shelf("frozen", "vegetable", "freezer", {
    frozenPeas: { name: "Frozen peas", fdc: 170016, measures: { cup: 134 }, pack: 454 },
    frozenCorn: { name: "Frozen corn", fdc: 168398, measures: { cup: 136 }, pack: 454 },
    frozenSpinach: { name: "Frozen spinach", fdc: 169287, pack: 454, cooked: 0.8 },
    frozenBlueberries: { name: "Frozen blueberries", fdc: 173950, pack: 454, group: "fruit" },
    edamame: { name: "Shelled edamame", fdc: 168410, pack: 340, group: "soy" },
    pierogi: { name: "Frozen pierogi", fdc: 2708720, pack: 454, group: "grain" }, // USDA's survey entry, ready to eat
  }),
  ...shelf("produce", "soy", "fridge", {
    tofu: { name: "Extra firm tofu", fdc: 174290, guess: { pack: 397 }, one: 397, cooked: 0.75 },
  }),
  ...shelf("spices_sauces", "other", "cupboard", {
    oliveOil: { name: "Olive oil", fdc: 171413, measures: { tbsp: 13.5 }, pack: 460, density: 0.92 },
    canolaOil: { name: "Canola oil", fdc: 172336, measures: { tbsp: 14 }, pack: 1300, density: 0.92 },
    sesameOil: { name: "Sesame oil", fdc: 171016, measures: { tbsp: 13.6 }, pack: 230, density: 0.92 },
    soySauce: { name: "Soy sauce", fdc: 174277, measures: { tbsp: 16 }, pack: 320, density: 1.08 },
    ciderVinegar: { name: "Cider vinegar", fdc: 173469, measures: { tbsp: 14.9 }, pack: 478, density: 1.01 },
    redWineVinegar: { name: "Red wine vinegar", fdc: 172240, measures: { tbsp: 14.9 }, pack: 500, density: 1.01 },
    balsamicVinegar: { name: "Balsamic vinegar", fdc: 172241, measures: { tbsp: 16 }, pack: 535, density: 1.08 },
    salt: { name: "Salt", fdc: 173468, measures: { tsp: 6 }, pack: 737 },
    blackPepper: { name: "Black pepper", fdc: 170931, measures: { tsp: 2.3 }, pack: 60 },
    paprika: { name: "Paprika", fdc: 171329, measures: { tsp: 2.3 }, pack: 60 },
    cumin: { name: "Cumin", fdc: 170923, measures: { tsp: 2.1 }, pack: 50 },
    chiliPowder: { name: "Chili powder", fdc: 171319, measures: { tsp: 2.7 }, pack: 70 },
    curryPowder: { name: "Curry powder", fdc: 170924, measures: { tsp: 2 }, pack: 50 },
    cinnamon: { name: "Cinnamon", fdc: 171320, measures: { tsp: 2.6 }, pack: 60 },
    garlicPowder: { name: "Garlic powder", fdc: 171325, measures: { tsp: 3.1 }, pack: 80 },
    oregano: { name: "Oregano", fdc: 171328, measures: { tsp: 1 }, pack: 20 },
    thyme: { name: "Dried thyme", fdc: 170938, measures: { tsp: 1 }, pack: 20 },
    marjoram: { name: "Marjoram", fdc: 170928, measures: { tsp: 0.6 }, pack: 10 },
    bayLeaves: { name: "Bay leaves", fdc: 170917, guess: { piece: 0.2 }, pack: 5 },
  }),
  ...shelf("spices_sauces", "vegetable", "cupboard", {
    marinara: { name: "Marinara sauce", fdc: 171192, pack: 680, group: "other" },
    pickles: { name: "Dill pickles", fdc: 168558, pack: 680 },
    sauerkraut: { name: "Sauerkraut", fdc: 169279, pack: 680 },
  }),
  ...shelf("spices_sauces", "other", "fridge", {
    mayonnaise: { name: "Mayonnaise", fdc: 171009, measures: { tbsp: 13.8 }, pack: 440 },
    mustard: { name: "Mustard", fdc: 172234, measures: { tsp: 5 }, pack: 340 },
    ketchup: { name: "Ketchup", fdc: 168556, measures: { tbsp: 17 }, pack: 570 },
    salsa: { name: "Salsa", fdc: 174524, measures: { tbsp: 18 }, pack: 454 },
    jam: { name: "Strawberry jam", fdc: 169641, measures: { tbsp: 20 }, pack: 370 },
    hummus: { name: "Hummus", fdc: 174289, measures: { tbsp: 15 }, pack: 283, group: "legumes" },
  }),
  ...shelf("drinks", "other", "fridge", {
    orangeJuice: { name: "Orange juice", fdc: 169100, measures: { cup: 249, glass: 249 }, pack: 1610, density: 1.05, group: "fruit" },
    water: { name: "Water", fdc: 173647, density: 1, free: true, location: "cupboard" },
  }),
} satisfies Record<string, StarterFood>;
export type FoodKey = keyof typeof FOODS;
export const FOOD_KEYS = Object.keys(FOODS) as FoodKey[];
