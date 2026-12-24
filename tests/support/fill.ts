// Fills an empty sample household through the same functions the app calls: people, food, recipes, a few planned days, food at home.
// Only sample people and round numbers. Also a program:  node tests/support/fill.ts home sample meals ...
import { randomUUID } from "node:crypto";
import { addStarterContent } from "../../src/content/add-starter-content.ts";
import {
  planRecipeOf,
  RECIPE_KEYS,
  recipeOf,
  starterSides,
} from "../../src/content/starter.ts";
import {
  buildMeal,
  type Diner,
  type PlanRecipe,
} from "../../src/domain/build-meal.ts";
import { type Location, SLOTS, type Slot } from "../../src/domain/drafts.ts";
import type { SetupEater } from "../../src/domain/plan.ts";
import type { Booster } from "../../src/domain/portioning.ts";
import { mealJson, setupJson, stockJson } from "../../src/domain/rpc.ts";
import { addDays, type IsoDate, todayIn } from "../../src/lib/dates.ts";
import { DAY } from "../database/sample.ts";
import {
  homeKitchen,
  isOutAtHome,
  LUNCH_AT_SCHOOL,
  nameThem,
  setUpSince,
  usualShops,
} from "./fill-home.ts";
import { smallSample } from "./fill-sample.ts";
import { type Client, signIn } from "./local.ts";

const NAMES = { adult1: "Adult 1", adult2: "Adult 2", teen: "Teen" } as const;
export type Who = keyof typeof NAMES;
const PEOPLE: Who[] = ["adult1", "adult2", "teen"];
const PAST_DAYS = 10;

async function people(
  client: Client,
  teenIsUsuallyAway: SetupEater["usuallyAway"],
) {
  const ids = {
    adult1: randomUUID(),
    adult2: randomUUID(),
    teen: randomUUID(),
  };
  const { data, error } = await client.rpc("setup_eaters", {
    p: setupJson(
      PEOPLE.map((who) => ({
        id: ids[who],
        name: NAMES[who],
        isMe: who === "adult1",
        targetMode: DAY[who].mode,
        target: {
          ...DAY[who].day,
          carbsG: null,
          fatG: null,
          fiberG: null,
          reviewOn: null,
        },
        usuallyAway: who === "teen" ? teenIsUsuallyAway : [],
      })),
    ),
  });
  if (error) throw error;
  return { ids, created: data === "created" };
}

export type Food = {
  dishes: { slots: Slot[]; recipe: PlanRecipe }[];
  sides: Booster[];
  /** Food, place, grams. null = there is some. */
  atHome: [productId: string, location: Location, grams: number | null][];
};
type IsOut = (who: Who, day: number, date: IsoDate, slot: Slot) => boolean;
const isOutInTests: IsOut = (who, day, _date, slot) =>
  who === "teen" && slot === "lunch" && day % 7 !== 0;

/** What every new household starts with, and some of it in the kitchen. */
async function startingFood(client: Client, isHome: boolean): Promise<Food> {
  const { idOf } = await addStarterContent(client);
  return {
    dishes: RECIPE_KEYS.map((key) => ({
      slots: recipeOf(key).slots,
      recipe: planRecipeOf(key, idOf),
    })),
    sides: starterSides(idOf),
    atHome: isHome
      ? homeKitchen(idOf)
      : [
          [idOf("food:eggs"), "fridge", 600],
          [idOf("food:milk"), "fridge", null],
          [idOf("food:carrots"), "fridge", null],
          [idOf("food:feta"), "fridge", 100],
          [idOf("food:rice"), "cupboard", 2000],
          [idOf("food:oliveOil"), "cupboard", null],
          [idOf("food:oats"), "cupboard", null],
          [idOf("food:blackBeans"), "cupboard", 850],
        ],
  };
}

/** Ten past days, today and three more, three meals a day. The dishes simply take turns. */
async function plan(
  client: Client,
  ids: Record<Who, string>,
  { dishes, sides }: Food,
  isOut: IsOut,
) {
  const today = todayIn("America/Los_Angeles");
  const meals = [];
  for (let day = -PAST_DAYS; day <= 3; day++) {
    const date = addDays(today, day);
    for (const [turn, slot] of SLOTS.entries()) {
      const choices = dishes.filter(({ slots }) => slots.includes(slot));
      const choice = choices[(day + PAST_DAYS + turn * 2) % choices.length];
      if (!choice) continue;
      const diners = PEOPLE.map(
        (who): Diner => ({
          eaterId: ids[who],
          away: isOut(who, day, date, slot),
          estimate: null,
          sizing: { mode: DAY[who].mode, day: DAY[who].day, otherMeals: [] },
        }),
      );
      meals.push(
        mealJson(
          buildMeal({
            id: randomUUID(),
            date,
            slot,
            recipe: choice.recipe,
            diners,
            boosters: sides,
            expected: null,
          }),
        ),
      );
    }
  }
  const { data, error } = await client.rpc("save_plan", { p_meals: meals });
  if (error) throw error;
  if (data !== "saved") throw new Error(`The plan was not saved: ${data}`);
}

async function kitchen(client: Client, { atHome }: Food) {
  const { error } = await client.rpc("set_stock", {
    p: atHome.map(([productId, location, amount]) =>
      stockJson({
        productId,
        location,
        amount: {
          amount,
          unit: amount === null ? null : "g",
          level: null,
          packG: null,
          isRough: false,
        },
        needsCheck: false,
        isStaple: null,
      }),
    ),
  });
  if (error) throw error;
}

/** Their tests work every number out again from tests/database/sample.ts. */
const SMALL = ["nutrition"];

/** home = as `pnpm demo` shows it: see fill-home.ts. */
type What = { food?: boolean; home?: boolean };

/** Does nothing if the household already has people. Returns the signed-in first adult. */
export async function fill(
  household: string,
  what: What = {},
): Promise<Client> {
  const { client, userId } = await signIn(household);
  await fillAs(client, userId, { ...what, small: SMALL.includes(household) });
  return client;
}

export async function fillAs(
  client: Client,
  userId: string,
  { food = true, small = false, home = false }: What & { small?: boolean },
) {
  const { ids, created } = await people(client, home ? LUNCH_AT_SCHOOL : []);
  // The second adult answered "Which one are you?" long ago. Also for households that were filled before.
  const { data: others } = await client
    .from("household_members")
    .select("user_id")
    .neq("user_id", userId)
    .throwOnError();
  const other = others[0]?.user_id;
  if (other)
    await client
      .from("eaters")
      .update({ user_id: other })
      .eq("name", NAMES.adult2)
      .is("user_id", null)
      .throwOnError();
  if (created && food) {
    const some = await (small
      ? smallSample(client)
      : startingFood(client, home));
    await plan(client, ids, some, home ? isOutAtHome : isOutInTests);
    await kitchen(client, some);
    if (home) {
      await setUpSince(
        client,
        addDays(todayIn("America/Los_Angeles"), -PAST_DAYS),
      );
      await usualShops(client);
    }
  }
  if (home) await nameThem(client, Object.values(NAMES));
}

if (import.meta.main)
  for (const household of process.argv.slice(2)) {
    await fill(household, {
      food: household !== "empty",
      home: household === "home",
    });
    console.log(`${household}: ready`);
  }
