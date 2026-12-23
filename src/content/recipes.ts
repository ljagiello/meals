// The recipes a new household starts with, in our own words. Every recipe is written for 3 people.
// Safe temperatures: 165 °F poultry and leftovers, 160 °F ground meat and egg dishes, 145 °F fish and whole cuts of pork, which
// then rest 3 minutes. Eggs: yolk and white firm. Read on 2026-12-22 at
// https://www.foodsafety.gov/food-safety-charts/safe-minimum-internal-temperatures (reviewed 2024-11-21),
// https://www.fsis.usda.gov/food-safety/safe-food-handling-and-preparation/food-safety-basics/safe-temperature-chart (updated 2025-04-14),
// https://www.cdc.gov/food-safety/prevention/index.html and https://www.fda.gov/food/buy-store-serve-safe-food/safe-food-handling
import type { ComponentRole, Slot, Unit } from "../domain/drafts.ts";
import type { FoodKey } from "./foods.ts";

/** Food, how much, unit, and how it goes in. No amount = to taste. */
export type Need = [
  food: FoodKey,
  quantity?: number,
  unit?: Exclude<Unit, "to_taste">,
  preparation?: string,
];
export type StarterRecipe = {
  title: string;
  /** Rows are narrow: two or three words. */
  shortTitle: string;
  minutes: number;
  slots: Slot[];
  parts: { name: string; role: ComponentRole; needs: Need[] }[];
  /** Amounts stand here exactly as in `parts`, so that the cook screen can change both together. */
  steps: { title: string; text: string; minutes?: number }[];
};
export const SERVINGS = 3;

export const RECIPES = {
  /* ---------- breakfast ---------- */
  yogurtBerries: {
    title: "Greek yogurt with berries, toasted oats and walnuts",
    shortTitle: "Yogurt and berries",
    minutes: 10,
    slots: ["breakfast"],
    parts: [
      {
        name: "Yogurt",
        role: "protein",
        needs: [["greekYogurt", 750, "g"]],
      },
      {
        name: "Toasted oats",
        role: "carb",
        needs: [
          ["oats", 150, "g"],
          ["walnuts", 60, "g", "chopped"],
          ["honey", 2, "tbsp"],
          ["cinnamon", 1, "tsp"],
        ],
      },
      {
        name: "Berries",
        role: "veg",
        needs: [
          ["strawberries", 300, "g", "sliced"],
          ["blueberries", 150, "g"],
        ],
      },
    ],
    steps: [
      {
        title: "Toast the oats",
        text: "Put 150 g rolled oats and 60 g chopped walnuts in a dry pan over medium heat. Stir until they smell nutty.",
        minutes: 5,
      },
      {
        title: "Sweeten",
        text: "Take the pan off the heat. Stir in 2 tbsp honey and 1 tsp cinnamon and let it cool while you do the rest.",
      },
      {
        title: "Cut the berries",
        text: "Rinse 300 g strawberries and 150 g blueberries. Slice the strawberries.",
      },
      {
        title: "Fill the bowls",
        text: "Spoon 750 g Greek yogurt into bowls. Top with the berries and the oats just before eating, so they stay crisp.",
      },
    ],
  },
  cottageCheeseToast: {
    title: "Cottage cheese with radishes and chives on rye toast (twarożek)",
    shortTitle: "Cottage cheese toast",
    minutes: 10,
    slots: ["breakfast"],
    parts: [
      {
        name: "Cottage cheese",
        role: "protein",
        needs: [
          ["cottageCheese", 600, "g"],
          ["sourCream", 3, "tbsp"],
          ["radishes", 100, "g", "finely diced"],
          ["chives", 3, "tbsp", "chopped"],
          ["salt"],
          ["blackPepper"],
        ],
      },
      {
        name: "Rye toast",
        role: "carb",
        needs: [
          ["ryeBread", 9, "slice"],
          ["butter", 1, "tbsp"],
        ],
      },
      {
        name: "Tomatoes",
        role: "veg",
        needs: [["tomatoes", 3, "piece", "sliced"]],
      },
    ],
    steps: [
      {
        title: "Cut the vegetables",
        text: "Finely dice 100 g radishes. Chop chives until you have 3 tbsp chives. Slice 3 tomatoes.",
      },
      {
        title: "Mix the cheese",
        text: "Stir 600 g cottage cheese with 3 tbsp sour cream, the radishes and the chives. Season with salt and plenty of black pepper.",
      },
      {
        title: "Toast the bread",
        text: "Toast 9 slices rye bread. Spread with 1 tbsp butter.",
        minutes: 3,
      },
      {
        title: "Serve",
        text: "Pile the cheese on the toast and put the tomatoes next to it. Salt the tomatoes at the table.",
      },
    ],
  },
  scrambledEggs: {
    title: "Scrambled eggs with ham, toast and tomatoes",
    shortTitle: "Scrambled eggs",
    minutes: 15,
    slots: ["breakfast"],
    parts: [
      {
        name: "Eggs with ham",
        role: "protein",
        needs: [
          ["eggs", 8, "piece"],
          ["milk", 3, "tbsp"],
          ["ham", 150, "g", "cut into strips"],
          ["butter", 1, "tbsp"],
          ["chives", 2, "tbsp", "chopped"],
          ["salt"],
          ["blackPepper"],
        ],
      },
      {
        name: "Toast",
        role: "carb",
        needs: [["wholeWheatBread", 6, "slice"]],
      },
      {
        name: "Tomatoes",
        role: "veg",
        needs: [["cherryTomatoes", 280, "g", "halved"]],
      },
    ],
    steps: [
      {
        title: "Get everything ready",
        text: "Halve 280 g cherry tomatoes. Cut 150 g ham into strips. Chop 2 tbsp chives.",
      },
      {
        title: "Beat the eggs",
        text: "Beat 8 eggs with 3 tbsp milk, a little salt and black pepper.",
      },
      {
        title: "Brown the ham",
        text: "Melt 1 tbsp butter in a wide pan over medium heat. Fry the ham until its edges brown.",
        minutes: 2,
      },
      {
        title: "Toast the bread",
        text: "Put 6 slices whole wheat bread in the toaster.",
      },
      {
        title: "Scramble",
        text: "Pour the eggs over the ham and turn the heat to low. Push them slowly across the pan until no liquid egg is left.",
        minutes: 4,
      },
      {
        title: "Serve",
        text: "Scatter the chives over the eggs. Serve with the toast and the tomatoes.",
      },
    ],
  },
  eggBeanBurritos: {
    title: "Egg and black bean burritos with cheddar and salsa",
    shortTitle: "Egg and bean burritos",
    minutes: 20,
    slots: ["breakfast"],
    parts: [
      {
        name: "Eggs and beans",
        role: "protein",
        needs: [
          ["eggs", 6, "piece"],
          ["blackBeans", 1, "can", "drained and rinsed"],
          ["redPeppers", 1, "piece", "diced"],
          ["cheddar", 80, "g", "grated"],
          ["oliveOil", 1, "tbsp"],
          ["cumin", 1, "tsp"],
          ["salt"],
        ],
      },
      {
        name: "Tortillas",
        role: "carb",
        needs: [["flourTortillas", 6, "piece"]],
      },
      {
        name: "Salsa",
        role: "sauce",
        needs: [["salsa", 150, "g"]],
      },
    ],
    steps: [
      {
        title: "Fry the pepper",
        text: "Dice 1 red bell pepper. Fry in 1 tbsp olive oil over medium heat until soft.",
        minutes: 5,
      },
      {
        title: "Add the beans",
        text: "Drain and rinse 1 can black beans. Add them to the pan with 1 tsp cumin and warm them through.",
        minutes: 2,
      },
      {
        title: "Cook the eggs",
        text: "Beat 6 eggs with a little salt and pour them into the pan. Stir until they are set. Take the pan off the heat and fold in 80 g grated cheddar.",
        minutes: 3,
      },
      {
        title: "Warm the tortillas",
        text: "Warm 6 flour tortillas in a dry pan, a few seconds on each side. Keep them in a clean towel.",
      },
      {
        title: "Roll",
        text: "Spoon the filling onto the tortillas, fold in the sides and roll them up. Serve with 150 g salsa.",
      },
    ],
  },
  peanutOatmeal: {
    title: "Peanut butter oatmeal with banana",
    shortTitle: "Peanut butter oatmeal",
    minutes: 10,
    slots: ["breakfast"],
    parts: [
      {
        name: "Oatmeal",
        role: "mixed",
        needs: [
          ["oats", 180, "g"],
          ["milk", 4, "cup"],
          ["peanutButter", 5, "tbsp"],
          ["cinnamon", 1, "tsp"],
          ["salt"],
        ],
      },
      {
        name: "Bananas",
        role: "veg",
        needs: [["bananas", 3, "piece", "sliced"]],
      },
    ],
    steps: [
      {
        title: "Warm the milk",
        text: "Bring 4 cups milk with a pinch of salt just to a simmer in a deep pot. Stay close, milk boils over fast.",
      },
      {
        title: "Cook the oats",
        text: "Stir in 180 g rolled oats and 1 tsp cinnamon. Cook over low heat, stirring now and then, until creamy.",
        minutes: 5,
      },
      {
        title: "Stir in the peanut butter",
        text: "Take the pot off the heat and stir in 5 tbsp peanut butter. Add a splash of water if it is too thick.",
      },
      {
        title: "Add the bananas",
        text: "Slice 3 bananas and lay the slices on top.",
      },
    ],
  },
  cottageCheesePancakes: {
    title: "Cottage cheese pancakes with yogurt and strawberries",
    shortTitle: "Cottage cheese pancakes",
    minutes: 25,
    slots: ["breakfast"],
    parts: [
      {
        name: "Pancakes",
        role: "mixed",
        needs: [
          ["cottageCheese", 450, "g"],
          ["eggs", 4, "piece"],
          ["flour", 150, "g"],
          ["sugar", 2, "tbsp"],
          ["bakingPowder", 2, "tsp"],
          ["vanilla", 1, "tsp"],
          ["canolaOil", 2, "tbsp"],
          ["salt"],
        ],
      },
      {
        name: "Yogurt",
        role: "sauce",
        needs: [["greekYogurt", 240, "g"]],
      },
      {
        name: "Strawberries",
        role: "veg",
        needs: [["strawberries", 300, "g", "sliced"]],
      },
    ],
    steps: [
      {
        title: "Mix the batter",
        text: "Mash 450 g cottage cheese with a fork. Beat in 4 eggs, 2 tbsp sugar and 1 tsp vanilla extract. Fold in 150 g flour, 2 tsp baking powder and a pinch of salt.",
      },
      {
        title: "Let it rest",
        text: "Leave the batter to thicken. Rinse and slice 300 g strawberries in the meantime.",
        minutes: 5,
      },
      {
        title: "Fry the first side",
        text: "Heat 2 tbsp canola oil in a wide pan over medium heat, half of it for each batch. Drop in small heaps of batter and fry until the edges look dry and the bottoms are golden.",
        minutes: 3,
      },
      {
        title: "Turn them",
        text: "Turn the pancakes and fry until they spring back when you press them. Keep them warm and fry the rest the same way.",
        minutes: 3,
      },
      {
        title: "Serve",
        text: "Serve the pancakes with 240 g Greek yogurt and the strawberries.",
      },
    ],
  },
  bakedEggs: {
    title: "Eggs baked in tomatoes with spinach and feta",
    shortTitle: "Eggs in tomato sauce",
    minutes: 25,
    slots: ["breakfast"],
    parts: [
      {
        name: "Eggs in tomato sauce",
        role: "mixed",
        needs: [
          ["eggs", 8, "piece"],
          ["dicedTomatoes", 1, "can"],
          ["spinach", 140, "g"],
          ["onions", 1, "piece", "diced"],
          ["garlic", 2, "clove", "sliced"],
          ["feta", 100, "g", "crumbled"],
          ["oliveOil", 1, "tbsp"],
          ["paprika", 2, "tsp"],
          ["salt"],
          ["blackPepper"],
        ],
      },
      {
        name: "Bread",
        role: "carb",
        needs: [["sourdough", 6, "slice"]],
      },
    ],
    steps: [
      {
        title: "Soften the onion",
        text: "Dice 1 onion and slice 2 cloves garlic. Cook them in 1 tbsp olive oil in a wide pan with a lid, over medium heat, until soft.",
        minutes: 5,
      },
      {
        title: "Simmer the sauce",
        text: "Add 1 can diced tomatoes and 2 tsp paprika. Season with salt and black pepper and let the sauce thicken.",
        minutes: 6,
      },
      {
        title: "Wilt the spinach",
        text: "Stir in 140 g baby spinach by the handful until it collapses.",
        minutes: 2,
      },
      {
        title: "Cook the eggs",
        text: "Make hollows in the sauce and break 8 eggs into them. Cover and cook over low heat until the whites and the yolks are firm.",
        minutes: 7,
      },
      {
        title: "Serve",
        text: "Crumble 100 g feta over the eggs. Serve with 6 slices sourdough bread.",
      },
    ],
  },
  salmonBagels: {
    title: "Smoked salmon bagels with cream cheese and cucumber",
    shortTitle: "Smoked salmon bagels",
    minutes: 10,
    slots: ["breakfast"],
    parts: [
      {
        name: "Smoked salmon",
        role: "protein",
        needs: [["smokedSalmon", 225, "g"]],
      },
      {
        name: "Bagels",
        role: "carb",
        needs: [
          ["bagels", 3, "piece"],
          ["creamCheese", 90, "g"],
        ],
      },
      {
        name: "Cucumber",
        role: "veg",
        needs: [
          ["cucumber", 1, "piece", "thinly sliced"],
          ["dill", 2, "tbsp", "chopped"],
          ["lemon", 1, "piece"],
          ["blackPepper"],
        ],
      },
    ],
    steps: [
      {
        title: "Slice the cucumber",
        text: "Slice 1 cucumber thinly. Chop 2 tbsp dill. Cut 1 lemon into wedges.",
      },
      {
        title: "Dress the cucumber",
        text: "Toss the cucumber with the dill, the juice of some of the lemon wedges and black pepper.",
      },
      {
        title: "Toast the bagels",
        text: "Split and toast 3 bagels.",
        minutes: 3,
      },
      {
        title: "Fill the bagels",
        text: "Spread 90 g cream cheese on the bagels. Top with 225 g smoked salmon and some of the cucumber. Serve with the rest of the lemon wedges.",
      },
    ],
  },

  /* ---------- lunch ---------- */
  turkeySandwiches: {
    title: "Turkey and cheddar sandwiches with apple slices",
    shortTitle: "Turkey sandwiches",
    minutes: 10,
    slots: ["lunch"],
    parts: [
      {
        name: "Sandwiches",
        role: "mixed",
        needs: [
          ["wholeWheatBread", 6, "slice"],
          ["turkeySlices", 300, "g"],
          ["cheddar", 90, "g", "sliced"],
          ["romaine", 60, "g"],
          ["tomatoes", 1, "piece", "sliced"],
          ["mayonnaise", 2, "tbsp"],
          ["mustard", 1, "tbsp"],
        ],
      },
      {
        name: "Apples",
        role: "veg",
        needs: [["apples", 3, "piece", "sliced"]],
      },
    ],
    steps: [
      {
        title: "Mix the spread",
        text: "Stir 2 tbsp mayonnaise with 1 tbsp mustard and spread it on 6 slices whole wheat bread.",
      },
      {
        title: "Cut the vegetables",
        text: "Slice 1 tomato. Rinse 60 g romaine and pat it dry, so that the bread stays crisp.",
      },
      {
        title: "Fill the sandwiches",
        text: "Layer 300 g sliced turkey breast, 90 g cheddar, the romaine and the tomato on half of the slices. Close and press lightly.",
      },
      {
        title: "Add the apples",
        text: "Core and slice 3 apples. For a lunch box, wrap the sandwiches and keep them cold until lunch.",
      },
    ],
  },
  lentilSoup: {
    title: "Red lentil soup with lemon, yogurt and bread",
    shortTitle: "Red lentil soup",
    minutes: 35,
    slots: ["lunch"],
    parts: [
      {
        name: "Soup",
        role: "mixed",
        needs: [
          ["redLentils", 300, "g"],
          ["vegetableBroth", 4, "cup"],
          ["carrots", 200, "g", "diced"],
          ["onions", 1, "piece", "diced"],
          ["garlic", 3, "clove", "sliced"],
          ["tomatoPaste", 2, "tbsp"],
          ["oliveOil", 2, "tbsp"],
          ["cumin", 2, "tsp"],
          ["paprika", 1, "tsp"],
          ["lemon", 1, "piece", "juiced"],
          ["salt"],
        ],
      },
      {
        name: "Yogurt",
        role: "sauce",
        needs: [["greekYogurt", 180, "g"]],
      },
      {
        name: "Bread",
        role: "carb",
        needs: [["sourdough", 6, "slice"]],
      },
    ],
    steps: [
      {
        title: "Cut the vegetables",
        text: "Dice 1 onion and 200 g carrots. Slice 3 cloves garlic.",
      },
      {
        title: "Fry the vegetables",
        text: "Heat 2 tbsp olive oil in a large pot over medium heat. Cook the onion and the carrots until they soften.",
        minutes: 6,
      },
      {
        title: "Add the spices",
        text: "Stir in the garlic, 2 tbsp tomato paste, 2 tsp cumin and 1 tsp paprika. Keep stirring until it smells sweet.",
        minutes: 1,
      },
      {
        title: "Simmer the lentils",
        text: "Rinse 300 g red lentils and add them with 4 cups vegetable broth and 2 cups of water. Bring to a boil, then simmer with the lid ajar until the lentils fall apart.",
        minutes: 18,
      },
      {
        title: "Finish the soup",
        text: "Blend half of the soup, or leave it as it is. Stir in the juice of 1 lemon and season with salt.",
      },
      {
        title: "Serve",
        text: "Top each bowl with some of the 180 g Greek yogurt. Serve with 6 slices sourdough bread.",
      },
    ],
  },
  chickenWraps: {
    title: "Chicken wraps with crisp romaine and garlic yogurt sauce",
    shortTitle: "Chicken wraps",
    minutes: 25,
    slots: ["lunch"],
    parts: [
      {
        name: "Chicken",
        role: "protein",
        needs: [
          ["chickenBreast", 500, "g", "cut into strips"],
          ["oliveOil", 1, "tbsp"],
          ["paprika", 2, "tsp"],
          ["garlicPowder", 1, "tsp"],
          ["salt"],
          ["blackPepper"],
        ],
      },
      {
        name: "Tortillas",
        role: "carb",
        needs: [["flourTortillas", 6, "piece"]],
      },
      {
        name: "Salad",
        role: "veg",
        needs: [
          ["romaine", 150, "g", "shredded"],
          ["tomatoes", 2, "piece", "diced"],
          ["cucumber", 1, "piece", "diced"],
        ],
      },
      {
        name: "Yogurt sauce",
        role: "sauce",
        needs: [
          ["greekYogurt", 200, "g"],
          ["garlic", 1, "clove", "grated"],
          ["dill", 2, "tbsp", "chopped"],
          ["salt"],
        ],
      },
    ],
    steps: [
      {
        title: "Season the chicken",
        text: "Cut 500 g chicken breast into strips. Toss with 1 tbsp olive oil, 2 tsp paprika, 1 tsp garlic powder, salt and black pepper.",
      },
      {
        title: "Fry the chicken",
        text: "Fry the strips in a hot pan, turning them, until they are browned and 165°F inside.",
        minutes: 8,
      },
      {
        title: "Stir the sauce",
        text: "Mix 200 g Greek yogurt with 1 clove garlic, grated, 2 tbsp dill and a pinch of salt.",
      },
      {
        title: "Cut the salad",
        text: "Shred 150 g romaine. Dice 2 tomatoes and 1 cucumber. Toss them together.",
      },
      {
        title: "Fill the wraps",
        text: "Warm 6 flour tortillas in a dry pan. Fill them with salad, chicken and sauce, and roll them up tightly.",
      },
    ],
  },
  tunaPastaSalad: {
    title: "Tuna pasta salad with peas, corn and lemon",
    shortTitle: "Tuna pasta salad",
    minutes: 20,
    slots: ["lunch"],
    parts: [
      {
        name: "Pasta salad",
        role: "mixed",
        needs: [
          ["pasta", 240, "g"],
          ["tuna", 3, "can", "drained"],
          ["frozenPeas", 150, "g"],
          ["frozenCorn", 150, "g"],
          ["celery", 100, "g", "thinly sliced"],
          ["greekYogurt", 150, "g"],
          ["mayonnaise", 3, "tbsp"],
          ["lemon", 1, "piece", "juiced"],
          ["parsley", 3, "tbsp", "chopped"],
          ["salt"],
          ["blackPepper"],
        ],
      },
    ],
    steps: [
      {
        title: "Cook the pasta",
        text: "Boil 240 g pasta in salted water, 1 minute longer than the pack says, because it firms up as it cools.",
        minutes: 11,
      },
      {
        title: "Add the vegetables",
        text: "Add 150 g frozen peas and 150 g frozen corn to the pot for the last 2 minutes. Drain, rinse with cold water and drain again.",
      },
      {
        title: "Stir the dressing",
        text: "In a large bowl, mix 150 g Greek yogurt, 3 tbsp mayonnaise and the juice of 1 lemon. Season with salt and black pepper.",
      },
      {
        title: "Put it together",
        text: "Drain 3 cans tuna and flake it into the bowl. Add the pasta, the vegetables, 100 g thinly sliced celery and 3 tbsp chopped parsley. Fold gently.",
      },
      {
        title: "Serve or chill",
        text: "Eat it right away, or keep it in the fridge for up to 3 days. Loosen it with a spoon of yogurt if it turns dry.",
      },
    ],
  },
  chickenNoodleSoup: {
    title: "Polish chicken soup with egg noodles (rosół)",
    shortTitle: "Chicken noodle soup",
    minutes: 45,
    slots: ["lunch"],
    parts: [
      {
        name: "Soup",
        role: "mixed",
        needs: [
          ["chickenThighs", 600, "g"],
          ["chickenBroth", 6, "cup"],
          ["carrots", 250, "g", "sliced"],
          ["celery", 150, "g", "sliced"],
          ["onions", 1, "piece", "halved"],
          ["parsley", 4, "tbsp", "chopped"],
          ["bayLeaves", 2, "piece"],
          ["salt"],
          ["blackPepper"],
        ],
      },
      {
        name: "Noodles",
        role: "carb",
        needs: [["eggNoodles", 220, "g"]],
      },
    ],
    steps: [
      {
        title: "Brown the onion",
        text: "Halve 1 onion and lay the pieces cut side down in a dry pot over medium heat until dark. This gives the soup its golden color.",
        minutes: 4,
      },
      {
        title: "Simmer the chicken",
        text: "Add 600 g chicken thighs, 6 cups chicken broth and 2 bay leaves. Bring to a gentle simmer and skim off the foam.",
        minutes: 15,
      },
      {
        title: "Add the vegetables",
        text: "Add 250 g carrots and 150 g celery, both sliced. Simmer until they are tender and the chicken is 165°F inside.",
        minutes: 12,
      },
      {
        title: "Cook the noodles",
        text: "Meanwhile, boil 220 g egg noodles in salted water in a second pot. Drain them.",
        minutes: 7,
      },
      {
        title: "Shred the chicken",
        text: "Take out the chicken, the onion and the bay leaves. Shred the chicken and put it back into the soup. Season with salt and black pepper.",
      },
      {
        title: "Serve",
        text: "Put noodles into each bowl, ladle the soup over them and sprinkle with 4 tbsp chopped parsley.",
      },
    ],
  },
  beanQuesadillas: {
    title: "Black bean and cheddar quesadillas with avocado salsa",
    shortTitle: "Bean quesadillas",
    minutes: 25,
    slots: ["lunch"],
    parts: [
      {
        name: "Quesadillas",
        role: "mixed",
        needs: [
          ["flourTortillas", 6, "piece"],
          ["blackBeans", 2, "can", "drained and rinsed"],
          ["cheddar", 170, "g", "grated"],
          ["frozenCorn", 100, "g"],
          ["greenOnions", 4, "piece", "sliced"],
          ["chiliPowder", 2, "tsp"],
          ["canolaOil", 1, "tbsp"],
        ],
      },
      {
        name: "Avocado salsa",
        role: "veg",
        needs: [
          ["avocado", 1, "piece", "diced"],
          ["tomatoes", 2, "piece", "diced"],
          ["lime", 1, "piece", "juiced"],
          ["cilantro", 3, "tbsp", "chopped"],
          ["salt"],
        ],
      },
    ],
    steps: [
      {
        title: "Mash the beans",
        text: "Drain and rinse 2 cans black beans. Mash them roughly with 2 tsp chili powder. Stir in 100 g frozen corn and 4 green onions, sliced.",
      },
      {
        title: "Make the salsa",
        text: "Dice 1 avocado and 2 tomatoes. Toss with the juice of 1 lime, 3 tbsp chopped cilantro and a pinch of salt.",
      },
      {
        title: "Fill the tortillas",
        text: "Spread the beans over one half of each of 6 flour tortillas. Sprinkle with 170 g grated cheddar and fold them shut.",
      },
      {
        title: "Fry the first side",
        text: "Brush a wide pan with some of the 1 tbsp canola oil. Fry the quesadillas in batches over medium heat until the bottoms are crisp.",
        minutes: 3,
      },
      {
        title: "Turn them",
        text: "Turn them and fry until the cheese has melted. Cut into wedges and serve with the salsa.",
        minutes: 3,
      },
    ],
  },
  eggFriedRice: {
    title: "Egg fried rice with edamame and peas",
    shortTitle: "Egg fried rice",
    minutes: 30,
    slots: ["lunch"],
    parts: [
      {
        name: "Fried rice",
        role: "mixed",
        needs: [
          ["rice", 240, "g"],
          ["eggs", 6, "piece"],
          ["edamame", 250, "g"],
          ["frozenPeas", 150, "g"],
          ["carrots", 150, "g", "finely diced"],
          ["greenOnions", 4, "piece", "sliced"],
          ["garlic", 2, "clove", "chopped"],
          ["ginger", 1, "tbsp", "grated"],
          ["soySauce", 3, "tbsp"],
          ["canolaOil", 2, "tbsp"],
          ["sesameOil", 2, "tsp"],
        ],
      },
    ],
    steps: [
      {
        title: "Cook the rice",
        text: "Rinse 240 g jasmine rice. Bring to a boil with 1½ cups of water, cover and cook on low heat. Spread it on a plate to cool. Rice from yesterday, kept in the fridge, works even better.",
        minutes: 12,
      },
      {
        title: "Get everything ready",
        text: "Finely dice 150 g carrots. Slice 4 green onions. Chop 2 cloves garlic and grate ginger until you have 1 tbsp ginger. Beat 6 eggs.",
      },
      {
        title: "Fry the eggs",
        text: "Heat half of the 2 tbsp canola oil in a wide pan over medium-high heat. Scramble the eggs until firm, then take them out.",
        minutes: 2,
      },
      {
        title: "Fry the vegetables",
        text: "Add the rest of the oil and the carrots, then 250 g edamame, 150 g frozen peas, the garlic and the ginger. Stir until everything is hot.",
        minutes: 5,
      },
      {
        title: "Add the rice",
        text: "Add the rice and press it against the pan so that it browns. Stir in 3 tbsp soy sauce, the eggs and 2 tsp sesame oil. Sprinkle with the green onions.",
        minutes: 4,
      },
    ],
  },
  chickpeaSalad: {
    title: "Chickpea salad with feta, boiled eggs and pita",
    shortTitle: "Chickpea feta salad",
    minutes: 20,
    slots: ["lunch"],
    parts: [
      {
        name: "Chickpea salad",
        role: "mixed",
        needs: [
          ["chickpeas", 2, "can", "drained and rinsed"],
          ["eggs", 6, "piece", "boiled and halved"],
          ["cherryTomatoes", 280, "g", "halved"],
          ["cucumber", 1, "piece", "diced"],
          ["feta", 120, "g", "crumbled"],
          ["olives", 60, "g"],
          ["parsley", 4, "tbsp", "chopped"],
          ["oliveOil", 2, "tbsp"],
          ["redWineVinegar", 1, "tbsp"],
          ["oregano", 1, "tsp"],
          ["blackPepper"],
        ],
      },
      {
        name: "Pita",
        role: "carb",
        needs: [["pita", 3, "piece"]],
      },
    ],
    steps: [
      {
        title: "Boil the eggs",
        text: "Put 6 eggs in boiling water and cook them hard. Cool them under cold water and peel them.",
        minutes: 10,
      },
      {
        title: "Stir the dressing",
        text: "In a large bowl, whisk 2 tbsp olive oil, 1 tbsp red wine vinegar, 1 tsp oregano and black pepper.",
      },
      {
        title: "Cut the vegetables",
        text: "Halve 280 g cherry tomatoes and dice 1 cucumber. Add them to the bowl with 60 g olives and 4 tbsp chopped parsley.",
      },
      {
        title: "Add the chickpeas",
        text: "Drain and rinse 2 cans chickpeas. Fold them in with 120 g crumbled feta. Taste before you add salt, because feta is salty.",
      },
      {
        title: "Serve",
        text: "Warm 3 whole wheat pitas in the toaster. Halve the eggs and put them on top of the salad.",
      },
    ],
  },
  zapiekanki: {
    title: "Open baguettes with mushrooms, ham and cheese (zapiekanki)",
    shortTitle: "Mushroom baguettes",
    minutes: 30,
    slots: ["lunch"],
    parts: [
      {
        name: "Baguettes",
        role: "mixed",
        needs: [
          ["baguette", 1, "piece"],
          ["mushrooms", 400, "g", "chopped"],
          ["onions", 1, "piece", "finely diced"],
          ["ham", 200, "g", "diced"],
          ["mozzarella", 170, "g", "shredded"],
          ["butter", 1, "tbsp"],
          ["chives", 2, "tbsp", "chopped"],
          ["salt"],
          ["blackPepper"],
        ],
      },
      {
        name: "Ketchup",
        role: "sauce",
        needs: [["ketchup", 3, "tbsp"]],
      },
      {
        name: "Cucumber sticks",
        role: "veg",
        needs: [["cucumber", 1, "piece", "cut into sticks"]],
      },
    ],
    steps: [
      {
        title: "Heat the oven",
        text: "Heat the oven to 400°F. Chop 400 g mushrooms and finely dice 1 onion.",
      },
      {
        title: "Fry the mushrooms",
        text: "Melt 1 tbsp butter in a wide pan. Fry the onion and the mushrooms over high heat until all the liquid is gone. Season with salt and black pepper.",
        minutes: 9,
      },
      {
        title: "Fill the baguettes",
        text: "Cut 1 baguette lengthwise into open halves and lay them on a sheet pan. Spread the mushrooms on top, then 200 g diced ham and 170 g shredded mozzarella.",
      },
      {
        title: "Bake",
        text: "Bake until the cheese bubbles and the edges are crisp.",
        minutes: 10,
      },
      {
        title: "Serve",
        text: "Zigzag 3 tbsp ketchup over the baguettes and sprinkle with 2 tbsp chives. Cut 1 cucumber into sticks and serve them alongside.",
      },
    ],
  },

  /* ---------- dinner ---------- */
  lemonChicken: {
    title: "Lemon chicken with rice and broccoli",
    shortTitle: "Lemon chicken",
    minutes: 35,
    slots: ["dinner"],
    parts: [
      {
        name: "Chicken",
        role: "protein",
        needs: [
          ["chickenBreast", 600, "g", "cut into strips"],
          ["oliveOil", 2, "tbsp"],
          ["garlic", 2, "clove", "sliced"],
          ["lemon", 1, "piece", "zest and juice"],
          ["salt"],
          ["blackPepper"],
        ],
      },
      {
        name: "Rice",
        role: "carb",
        needs: [["rice", 300, "g"]],
      },
      {
        name: "Broccoli",
        role: "veg",
        needs: [
          ["broccoli", 450, "g", "cut into florets"],
          ["butter", 1, "tbsp"],
        ],
      },
    ],
    steps: [
      {
        title: "Cook the rice",
        text: "Rinse 300 g jasmine rice. Bring to a boil with 2 cups of water, cover and leave on low heat. Then let it stand with the lid on.",
        minutes: 12,
      },
      {
        title: "Season the chicken",
        text: "Cut 600 g chicken breast into strips. Grate the zest of 1 lemon over them and toss with half of the 2 tbsp olive oil, salt and black pepper.",
      },
      {
        title: "Fry the chicken",
        text: "Heat the rest of the oil in a wide pan over medium-high heat. Fry the chicken until it is golden and 165°F inside.",
        minutes: 8,
      },
      {
        title: "Steam the broccoli",
        text: "Cut 450 g broccoli into florets. Steam them over boiling water until bright green, then toss with 1 tbsp butter.",
        minutes: 5,
      },
      {
        title: "Finish with lemon",
        text: "Slice 2 cloves garlic and stir into the chicken for the last minute. Turn off the heat and squeeze the lemon over the pan.",
        minutes: 1,
      },
    ],
  },
  bakedSalmon: {
    title: "Baked salmon with dill potatoes and roast carrots",
    shortTitle: "Baked salmon",
    minutes: 45,
    slots: ["dinner"],
    parts: [
      {
        name: "Salmon",
        role: "protein",
        needs: [
          ["salmon", 600, "g"],
          ["lemon", 1, "piece"],
          ["salt"],
          ["blackPepper"],
        ],
      },
      {
        name: "Potatoes",
        role: "carb",
        needs: [
          ["potatoes", 900, "g", "in chunks"],
          ["butter", 1, "tbsp"],
          ["dill", 3, "tbsp", "chopped"],
        ],
      },
      {
        name: "Carrots",
        role: "veg",
        needs: [
          ["carrots", 450, "g", "cut into sticks"],
          ["oliveOil", 1, "tbsp"],
          ["honey", 1, "tsp"],
        ],
      },
    ],
    steps: [
      {
        title: "Roast the carrots",
        text: "Heat the oven to 425°F. Cut 450 g carrots into sticks, toss with 1 tbsp olive oil, 1 tsp honey and salt, and roast on one half of a sheet pan.",
        minutes: 15,
      },
      {
        title: "Boil the potatoes",
        text: "Cut 900 g potatoes into chunks. Cover with cold salted water, bring to a boil and cook until a knife slides in.",
        minutes: 15,
      },
      {
        title: "Season the salmon",
        text: "Pat 600 g salmon dry. Season with salt and black pepper. Cut a few thin slices from 1 lemon and lay them on the fish.",
      },
      {
        title: "Bake the salmon",
        text: "Put the salmon next to the carrots. Bake until it flakes easily and is 145°F inside.",
        minutes: 12,
      },
      {
        title: "Finish the potatoes",
        text: "Drain the potatoes and toss them with 1 tbsp butter and 3 tbsp dill. Squeeze the rest of the lemon over the salmon.",
      },
    ],
  },
  beefTacos: {
    title: "Beef tacos with lime slaw and avocado",
    shortTitle: "Beef tacos",
    minutes: 30,
    slots: ["dinner"],
    parts: [
      {
        name: "Beef",
        role: "protein",
        needs: [
          ["groundBeef", 600, "g"],
          ["onions", 1, "piece", "finely diced"],
          ["tomatoPaste", 2, "tbsp"],
          ["chiliPowder", 2, "tbsp"],
          ["cumin", 2, "tsp"],
          ["salt"],
        ],
      },
      {
        name: "Tortillas",
        role: "carb",
        needs: [["cornTortillas", 12, "piece"]],
      },
      {
        name: "Slaw and avocado",
        role: "veg",
        needs: [
          ["cabbage", 300, "g", "shredded"],
          ["avocado", 1, "piece", "sliced"],
          ["lime", 2, "piece", "juiced"],
          ["cilantro", 4, "tbsp", "chopped"],
          ["salt"],
        ],
      },
      {
        name: "Sour cream",
        role: "sauce",
        needs: [["sourCream", 90, "g"]],
      },
    ],
    steps: [
      {
        title: "Make the slaw",
        text: "Shred 300 g green cabbage. Rub it with the juice of 2 limes, 4 tbsp chopped cilantro and salt until it softens.",
      },
      {
        title: "Brown the beef",
        text: "Finely dice 1 onion. Fry with 600 g ground beef in a wide pan over medium-high heat, breaking up the meat, until nothing is pink and it is 160°F inside.",
        minutes: 8,
      },
      {
        title: "Season the beef",
        text: "Stir in 2 tbsp tomato paste, 2 tbsp chili powder, 2 tsp cumin, salt and half a cup of water. Simmer until thick.",
        minutes: 5,
      },
      {
        title: "Warm the tortillas",
        text: "Warm 12 corn tortillas in a dry pan, half a minute on each side. Keep them wrapped in a towel.",
      },
      {
        title: "Serve",
        text: "Slice 1 avocado. Fill the tortillas with beef, slaw and avocado, and top with 90 g sour cream.",
      },
    ],
  },
  porkTenderloin: {
    title: "Pork tenderloin with peppers and roast potatoes",
    shortTitle: "Pork tenderloin",
    minutes: 45,
    slots: ["dinner"],
    parts: [
      {
        name: "Pork",
        role: "protein",
        needs: [
          ["porkTenderloin", 600, "g"],
          ["mustard", 2, "tbsp"],
          ["honey", 1, "tbsp"],
          ["thyme", 1, "tsp"],
          ["oliveOil", 1, "tbsp"],
          ["salt"],
          ["blackPepper"],
        ],
      },
      {
        name: "Potatoes",
        role: "carb",
        needs: [
          ["potatoes", 900, "g", "in wedges"],
          ["oliveOil", 2, "tbsp"],
          ["paprika", 1, "tsp"],
        ],
      },
      {
        name: "Peppers",
        role: "veg",
        needs: [
          ["redPeppers", 3, "piece", "in wide strips"],
          ["redOnion", 1, "piece", "in wedges"],
          ["oliveOil", 1, "tsp"],
        ],
      },
    ],
    steps: [
      {
        title: "Roast the potatoes",
        text: "Heat the oven to 425°F. Cut 900 g potatoes into wedges, toss with 2 tbsp olive oil, 1 tsp paprika and salt, and spread them on a sheet pan.",
        minutes: 15,
      },
      {
        title: "Brown the pork",
        text: "Pat 600 g pork tenderloin dry and season it with salt and black pepper. Brown it on all sides in 1 tbsp olive oil in a hot pan.",
        minutes: 6,
      },
      {
        title: "Glaze the pork",
        text: "Stir 2 tbsp mustard with 1 tbsp honey and 1 tsp thyme. Brush it over the pork.",
      },
      {
        title: "Cut the peppers",
        text: "Cut 3 red bell peppers into wide strips and 1 red onion into wedges. Toss with 1 tsp olive oil.",
      },
      {
        title: "Roast everything",
        text: "Lay the pork, the peppers and the onion next to the potatoes. Roast until the thickest part of the pork is 145°F.",
        minutes: 16,
      },
      {
        title: "Rest and slice",
        text: "Leave the pork on a board before you slice it, so that it finishes cooking and keeps its juice.",
        minutes: 5,
      },
    ],
  },
  chickenCurry: {
    title: "Chicken and chickpea curry with rice",
    shortTitle: "Chicken curry",
    minutes: 40,
    slots: ["dinner"],
    parts: [
      {
        name: "Curry",
        role: "mixed",
        needs: [
          ["chickenThighs", 600, "g", "in bite-size pieces"],
          ["chickpeas", 1, "can", "drained and rinsed"],
          ["coconutMilk", 1, "can"],
          ["dicedTomatoes", 1, "can"],
          ["spinach", 140, "g"],
          ["onions", 1, "piece", "diced"],
          ["garlic", 3, "clove", "chopped"],
          ["ginger", 1, "tbsp", "grated"],
          ["curryPowder", 2, "tbsp"],
          ["canolaOil", 1, "tbsp"],
          ["salt"],
        ],
      },
      {
        name: "Rice",
        role: "carb",
        needs: [["rice", 240, "g"]],
      },
    ],
    steps: [
      {
        title: "Cook the rice",
        text: "Rinse 240 g jasmine rice. Bring to a boil with 1½ cups of water, cover and leave on low heat. Then let it stand with the lid on.",
        minutes: 12,
      },
      {
        title: "Soften the onion",
        text: "Dice 1 onion. Cook in 1 tbsp canola oil in a deep pan over medium heat. Chop 3 cloves garlic and grate 1 tbsp ginger.",
        minutes: 5,
      },
      {
        title: "Brown the chicken",
        text: "Cut 600 g chicken thighs into bite-size pieces. Add them with the garlic, the ginger and 2 tbsp curry powder, and stir until the outside is no longer pink.",
        minutes: 5,
      },
      {
        title: "Simmer the curry",
        text: "Add 1 can diced tomatoes, 1 can coconut milk and 1 can chickpeas, drained and rinsed. Simmer until the sauce coats a spoon and the chicken is 165°F inside.",
        minutes: 15,
      },
      {
        title: "Add the spinach",
        text: "Stir in 140 g baby spinach until it wilts. Season with salt and serve over the rice.",
        minutes: 2,
      },
    ],
  },
  turkeyChili: {
    title: "Turkey and bean chili with rice and yogurt",
    shortTitle: "Turkey chili",
    minutes: 45,
    slots: ["dinner"],
    parts: [
      {
        name: "Chili",
        role: "mixed",
        needs: [
          ["groundTurkey", 450, "g"],
          ["kidneyBeans", 1, "can", "drained and rinsed"],
          ["crushedTomatoes", 1, "can"],
          ["redPeppers", 2, "piece", "diced"],
          ["onions", 1, "piece", "diced"],
          ["garlic", 3, "clove", "chopped"],
          ["chiliPowder", 2, "tbsp"],
          ["cumin", 2, "tsp"],
          ["oliveOil", 1, "tbsp"],
          ["salt"],
        ],
      },
      {
        name: "Rice",
        role: "carb",
        needs: [["rice", 200, "g"]],
      },
      {
        name: "Yogurt",
        role: "sauce",
        needs: [["greekYogurt", 150, "g"]],
      },
    ],
    steps: [
      {
        title: "Cut the vegetables",
        text: "Dice 1 onion and 2 red bell peppers. Chop 3 cloves garlic.",
      },
      {
        title: "Brown the turkey",
        text: "Heat 1 tbsp olive oil in a large pot over medium-high heat. Fry 450 g ground turkey, breaking it up, until nothing is pink and it is 165°F inside.",
        minutes: 7,
      },
      {
        title: "Add the vegetables",
        text: "Add the onion, the peppers and the garlic, then 2 tbsp chili powder and 2 tsp cumin. Cook until the onion is soft.",
        minutes: 6,
      },
      {
        title: "Simmer the chili",
        text: "Add 1 can crushed tomatoes, 1 can kidney beans, drained and rinsed, and half a cup of water. Simmer with the lid ajar and stir now and then.",
        minutes: 20,
      },
      {
        title: "Cook the rice",
        text: "Meanwhile, rinse 200 g jasmine rice. Bring to a boil with 1¼ cups of water, cover and leave on low heat.",
        minutes: 12,
      },
      {
        title: "Serve",
        text: "Season the chili with salt. Serve it with the rice and a spoon of the 150 g Greek yogurt.",
      },
    ],
  },
  pierogi: {
    title: "Pierogi with turkey kielbasa, browned onions and beet salad",
    shortTitle: "Pierogi",
    minutes: 30,
    slots: ["dinner"],
    parts: [
      {
        name: "Kielbasa",
        role: "protein",
        needs: [["turkeyKielbasa", 370, "g", "sliced"]],
      },
      {
        name: "Pierogi",
        role: "carb",
        needs: [
          ["pierogi", 750, "g"],
          ["onions", 2, "piece", "sliced"],
          ["butter", 2, "tbsp"],
        ],
      },
      {
        name: "Beet salad",
        role: "veg",
        needs: [
          ["cookedBeets", 350, "g", "coarsely grated"],
          ["apples", 1, "piece", "coarsely grated"],
          ["ciderVinegar", 1, "tbsp"],
          ["oliveOil", 1, "tsp"],
          ["salt"],
          ["blackPepper"],
        ],
      },
      {
        name: "Yogurt",
        role: "sauce",
        needs: [["greekYogurt", 150, "g"]],
      },
    ],
    steps: [
      {
        title: "Make the beet salad",
        text: "Coarsely grate 350 g cooked beets and 1 apple. Toss with 1 tbsp cider vinegar, 1 tsp olive oil, salt and black pepper.",
      },
      {
        title: "Brown the onions",
        text: "Slice 2 onions. Cook slowly in 2 tbsp butter in a wide pan over medium-low heat until golden brown.",
        minutes: 12,
      },
      {
        title: "Brown the kielbasa",
        text: "Slice 370 g turkey kielbasa. Fry the slices in a second pan until both sides are browned and hot all the way through.",
        minutes: 6,
      },
      {
        title: "Boil the pierogi",
        text: "Slide 750 g frozen pierogi into a big pot of boiling salted water. Stir once. Cook until they have floated for 2 minutes.",
        minutes: 6,
      },
      {
        title: "Toss and serve",
        text: "Lift the pierogi into the onions with a slotted spoon and turn them until glossy. Serve with the kielbasa, the beet salad and 150 g Greek yogurt.",
      },
    ],
  },
  spaghettiBolognese: {
    title: "Spaghetti bolognese with green salad",
    shortTitle: "Spaghetti bolognese",
    minutes: 45,
    slots: ["dinner"],
    parts: [
      {
        name: "Meat sauce",
        role: "mixed",
        needs: [
          ["groundBeef", 500, "g"],
          ["crushedTomatoes", 1, "can"],
          ["carrots", 120, "g", "finely diced"],
          ["celery", 100, "g", "finely diced"],
          ["onions", 1, "piece", "finely diced"],
          ["garlic", 2, "clove", "chopped"],
          ["tomatoPaste", 2, "tbsp"],
          ["oliveOil", 1, "tbsp"],
          ["oregano", 1, "tsp"],
          ["parmesan", 45, "g", "grated"],
          ["salt"],
          ["blackPepper"],
        ],
      },
      {
        name: "Spaghetti",
        role: "carb",
        needs: [["spaghetti", 300, "g"]],
      },
      {
        name: "Salad",
        role: "veg",
        needs: [
          ["romaine", 200, "g", "torn"],
          ["balsamicVinegar", 1, "tbsp"],
          ["oliveOil", 1, "tbsp"],
        ],
      },
    ],
    steps: [
      {
        title: "Cook the vegetables",
        text: "Finely dice 1 onion, 120 g carrots and 100 g celery. Cook them in 1 tbsp olive oil in a deep pan over medium heat until soft.",
        minutes: 7,
      },
      {
        title: "Brown the beef",
        text: "Turn up the heat. Add 500 g ground beef and 2 cloves garlic, chopped. Break up the meat and fry until nothing is pink and it is 160°F inside.",
        minutes: 7,
      },
      {
        title: "Simmer the sauce",
        text: "Stir in 2 tbsp tomato paste, 1 tsp oregano and 1 can crushed tomatoes. Season with salt and black pepper and simmer until thick.",
        minutes: 20,
      },
      {
        title: "Cook the spaghetti",
        text: "Meanwhile, boil 300 g spaghetti in salted water. Save a cup of the cooking water before you drain it.",
        minutes: 10,
      },
      {
        title: "Dress the salad",
        text: "Tear 200 g romaine into a bowl and toss it with 1 tbsp balsamic vinegar and 1 tbsp olive oil.",
      },
      {
        title: "Finish the sauce",
        text: "Stir 45 g grated parmesan into the sauce and loosen it with some of the cooking water. Spoon it over the spaghetti.",
      },
    ],
  },
  shrimpStirFry: {
    title: "Shrimp and vegetable stir-fry with rice noodles",
    shortTitle: "Shrimp stir-fry",
    minutes: 30,
    slots: ["dinner"],
    parts: [
      {
        name: "Shrimp",
        role: "protein",
        needs: [
          ["shrimp", 600, "g", "peeled"],
          ["canolaOil", 1, "tbsp"],
          ["garlic", 3, "clove", "sliced"],
          ["ginger", 1, "tbsp", "grated"],
        ],
      },
      {
        name: "Rice noodles",
        role: "carb",
        needs: [["riceNoodles", 270, "g"]],
      },
      {
        name: "Vegetables",
        role: "veg",
        needs: [
          ["greenBeans", 250, "g", "halved"],
          ["redPeppers", 1, "piece", "in strips"],
          ["carrots", 150, "g", "in thin sticks"],
          ["canolaOil", 1, "tbsp"],
        ],
      },
      {
        name: "Sauce",
        role: "sauce",
        needs: [
          ["soySauce", 4, "tbsp"],
          ["honey", 2, "tbsp"],
          ["lime", 1, "piece", "juiced"],
          ["sesameOil", 1, "tbsp"],
          ["cornstarch", 1, "tsp"],
        ],
      },
    ],
    steps: [
      {
        title: "Soak the noodles",
        text: "Pour boiling water over 270 g rice noodles and leave them until they bend easily. Drain and rinse with cold water.",
        minutes: 8,
      },
      {
        title: "Stir the sauce",
        text: "Mix 4 tbsp soy sauce, 2 tbsp honey, the juice of 1 lime, 1 tbsp sesame oil and 1 tsp cornstarch.",
      },
      {
        title: "Cut the vegetables",
        text: "Halve 250 g green beans. Cut 1 red bell pepper into strips and 150 g carrots into thin sticks. Slice 3 cloves garlic and grate 1 tbsp ginger.",
      },
      {
        title: "Fry the vegetables",
        text: "Heat 1 tbsp canola oil in a wide pan over high heat. Stir-fry the vegetables until they are tender but still have a bite, then take them out.",
        minutes: 6,
      },
      {
        title: "Fry the shrimp",
        text: "Pat 600 g shrimp dry. Fry them with the garlic and the ginger in 1 tbsp canola oil until they are pink and firm all the way through.",
        minutes: 4,
      },
      {
        title: "Put it together",
        text: "Pour in the sauce and let it bubble until glossy. Serve over the noodles with the vegetables.",
        minutes: 1,
      },
    ],
  },
  porkCutlets: {
    title:
      "Breaded pork cutlets with mashed potatoes and cucumber salad (schabowe)",
    shortTitle: "Pork cutlets",
    minutes: 45,
    slots: ["dinner"],
    parts: [
      {
        name: "Cutlets",
        role: "protein",
        needs: [
          ["porkChops", 550, "g"],
          ["eggs", 1, "piece"],
          ["flour", 40, "g"],
          ["breadcrumbs", 70, "g"],
          ["canolaOil", 3, "tbsp"],
          ["salt"],
          ["blackPepper"],
        ],
      },
      {
        name: "Mashed potatoes",
        role: "carb",
        needs: [
          ["potatoes", 900, "g", "peeled, in chunks"],
          ["milk", 100, "ml"],
          ["butter", 2, "tbsp"],
          ["salt"],
        ],
      },
      {
        name: "Cucumber salad",
        role: "veg",
        needs: [
          ["cucumber", 2, "piece", "thinly sliced"],
          ["sourCream", 90, "g"],
          ["dill", 2, "tbsp", "chopped"],
          ["lemon", 0.5, "piece", "juiced"],
          ["salt"],
        ],
      },
    ],
    steps: [
      {
        title: "Boil the potatoes",
        text: "Peel 900 g potatoes and cut them into chunks. Cover with cold salted water, bring to a boil and cook until soft.",
        minutes: 18,
      },
      {
        title: "Make the cucumber salad",
        text: "Slice 2 cucumbers thinly, sprinkle with salt and squeeze out the water after a few minutes. Stir in 90 g sour cream, 2 tbsp dill and the juice of ½ lemon.",
        minutes: 5,
      },
      {
        title: "Pound the pork",
        text: "Lay 550 g pork chops between sheets of baking paper and pound them until they are as thin as your little finger. Season with salt and black pepper.",
      },
      {
        title: "Bread the cutlets",
        text: "Set out three plates: 40 g flour, 1 egg, beaten, and 70 g breadcrumbs. Turn the cutlets in each, in this order, and press the crumbs on.",
      },
      {
        title: "Fry the cutlets",
        text: "Heat 3 tbsp canola oil in a wide pan over medium heat. Fry the cutlets on both sides until they are golden and 145°F inside. Let them rest for 3 minutes.",
        minutes: 8,
      },
      {
        title: "Mash the potatoes",
        text: "Drain the potatoes. Mash them with 100 ml milk, 2 tbsp butter and salt.",
      },
    ],
  },
  codWhiteBeans: {
    title: "Cod with white beans, cherry tomatoes and spinach",
    shortTitle: "Cod and white beans",
    minutes: 30,
    slots: ["dinner"],
    parts: [
      {
        name: "Cod",
        role: "protein",
        needs: [
          ["cod", 600, "g"],
          ["lemon", 1, "piece"],
          ["salt"],
          ["blackPepper"],
        ],
      },
      {
        name: "Beans and tomatoes",
        role: "veg",
        needs: [
          ["whiteBeans", 2, "can", "drained and rinsed"],
          ["cherryTomatoes", 280, "g"],
          ["spinach", 140, "g"],
          ["garlic", 3, "clove", "sliced"],
          ["oliveOil", 3, "tbsp"],
          ["oregano", 1, "tsp"],
          ["salt"],
        ],
      },
      {
        name: "Bread",
        role: "carb",
        needs: [["sourdough", 6, "slice"]],
      },
    ],
    steps: [
      {
        title: "Cook the tomatoes",
        text: "Slice 3 cloves garlic. Warm in 3 tbsp olive oil in a wide pan with a lid. Add 280 g cherry tomatoes and 1 tsp oregano and cook until the tomatoes burst.",
        minutes: 7,
      },
      {
        title: "Add the beans",
        text: "Drain and rinse 2 cans white beans. Stir them in with a splash of water and salt, and let them get hot.",
        minutes: 3,
      },
      {
        title: "Season the cod",
        text: "Pat 600 g cod dry. Season with salt and black pepper and the grated zest of 1 lemon.",
      },
      {
        title: "Steam the cod",
        text: "Stir 140 g baby spinach into the beans. Lay the cod on top, cover and cook over medium heat until it flakes and is 145°F inside.",
        minutes: 9,
      },
      {
        title: "Serve",
        text: "Toast 6 slices sourdough bread. Squeeze the lemon over the cod and serve it with the beans and their juice.",
      },
    ],
  },
  tofuPeanutNoodles: {
    title: "Crispy tofu with peanut noodles and broccoli",
    shortTitle: "Tofu peanut noodles",
    minutes: 35,
    slots: ["dinner"],
    parts: [
      {
        name: "Tofu",
        role: "protein",
        needs: [
          ["tofu", 2, "pack", "cubed"],
          ["cornstarch", 2, "tbsp"],
          ["canolaOil", 2, "tbsp"],
          ["soySauce", 1, "tbsp"],
        ],
      },
      {
        name: "Peanut noodles",
        role: "carb",
        needs: [
          ["wholeWheatSpaghetti", 270, "g"],
          ["peanutButter", 5, "tbsp"],
          ["soySauce", 3, "tbsp"],
          ["lime", 1, "piece", "juiced"],
          ["honey", 1, "tbsp"],
          ["ginger", 1, "tbsp", "grated"],
          ["garlic", 1, "clove", "grated"],
        ],
      },
      {
        name: "Broccoli",
        role: "veg",
        needs: [
          ["broccoli", 400, "g", "cut into florets"],
          ["sesameSeeds", 1, "tbsp"],
        ],
      },
    ],
    steps: [
      {
        title: "Press the tofu",
        text: "Wrap 2 packs extra firm tofu in a clean towel and put something heavy on top. Then cut into cubes and toss with 1 tbsp soy sauce and 2 tbsp cornstarch.",
        minutes: 10,
      },
      {
        title: "Stir the peanut sauce",
        text: "Whisk 5 tbsp peanut butter, 3 tbsp soy sauce, the juice of 1 lime, 1 tbsp honey, 1 tbsp ginger and 1 clove garlic, both grated. Thin it with a splash of hot water.",
      },
      {
        title: "Boil the noodles",
        text: "Boil 270 g whole wheat spaghetti in salted water.",
        minutes: 9,
      },
      {
        title: "Add the broccoli",
        text: "Cut 400 g broccoli into florets and add them to the pasta pot for the last 3 minutes. Drain both and pick out the broccoli.",
        minutes: 3,
      },
      {
        title: "Fry the tofu",
        text: "Heat 2 tbsp canola oil in a wide pan over medium-high heat. Fry the tofu, turning it, until all sides are crisp.",
        minutes: 9,
      },
      {
        title: "Toss and serve",
        text: "Toss the spaghetti with the peanut sauce. Top with the tofu and the broccoli, and sprinkle with 1 tbsp sesame seeds.",
      },
    ],
  },
  cabbageRollSkillet: {
    title: "Cabbage roll skillet with pork, rice and tomatoes (gołąbki)",
    shortTitle: "Cabbage roll skillet",
    minutes: 45,
    slots: ["dinner"],
    parts: [
      {
        name: "Cabbage, pork and rice",
        role: "mixed",
        needs: [
          ["groundPork", 500, "g"],
          ["cabbage", 600, "g", "in small squares"],
          ["rice", 180, "g"],
          ["crushedTomatoes", 1, "can"],
          ["onions", 1, "piece", "diced"],
          ["garlic", 2, "clove", "chopped"],
          ["paprika", 2, "tsp"],
          ["marjoram", 1, "tsp"],
          ["salt"],
          ["blackPepper"],
        ],
      },
      {
        name: "Dill yogurt",
        role: "sauce",
        needs: [
          ["greekYogurt", 200, "g"],
          ["dill", 3, "tbsp", "chopped"],
        ],
      },
    ],
    steps: [
      {
        title: "Cut the cabbage",
        text: "Cut 600 g green cabbage into small squares. Dice 1 onion and chop 2 cloves garlic.",
      },
      {
        title: "Brown the pork",
        text: "Fry 500 g ground pork and the onion in a wide, deep pan with a lid over medium-high heat, breaking up the meat, until nothing is pink and it is 160°F inside.",
        minutes: 8,
      },
      {
        title: "Add the cabbage",
        text: "Add the cabbage, the garlic, 2 tsp paprika and 1 tsp marjoram. Season with salt and black pepper and stir until the cabbage starts to soften.",
        minutes: 5,
      },
      {
        title: "Simmer with the rice",
        text: "Stir in 180 g jasmine rice, 1 can crushed tomatoes and 1½ cups of water. Cover and simmer on low heat, stirring twice, until the rice is tender.",
        minutes: 20,
      },
      {
        title: "Rest and serve",
        text: "Turn off the heat and leave the lid on for a few minutes. Mix 200 g Greek yogurt with 3 tbsp dill and spoon it on top.",
        minutes: 5,
      },
    ],
  },
} satisfies Record<string, StarterRecipe>;
export type RecipeKey = keyof typeof RECIPES;
