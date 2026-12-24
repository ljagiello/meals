// Which planned meal the page of a dish is about, and what its foods say beside their names. Pure.
import { isAllAtHome, type Need, type Use } from "@/domain/needs";
import type { PlannedMeal } from "@/features/cook/planned-meal";
import type { PlateSide } from "@/features/cook/plates";
import { dayAndNumber, listOf, when } from "@/features/meals/words";
import { addDays, type IsoDate } from "@/lib/dates";

/** `meals` = the planned meals with this dish from today on, in their order. `asked` = the one a link names. */
export function mealOfDish(
  meals: PlannedMeal[],
  asked: string | null,
  today: IsoDate,
): PlannedMeal | null {
  const one = meals.find(({ id }) => id === asked);
  if (one) {
    // Leftovers are cooked and bought with the meal before.
    const pot = meals.find(({ id }) => id === one.leftoverOf);
    return pot && !pot.isEaten ? pot : one;
  }
  return (
    meals.find(({ date, slot }) => date === today && slot === "dinner") ??
    meals.find(({ leftoverOf, isEaten }) => !leftoverOf && !isEaten) ??
    null
  );
}

/** Whether anything has to be there for it. Not if it is eaten, nor for leftovers without a glass beside them. */
export const takesFood = ({
  isEaten,
  leftoverOf,
  sides,
}: Pick<PlannedMeal, "isEaten" | "leftoverOf" | "sides">): boolean =>
  !isEaten && (leftoverOf === null || sides.length > 0);

/** "45 minutes, for 3 on Saturday". A day more than a week away has its number, because there is a Saturday before it. */
export function forWhom(
  minutes: number | null,
  people: number,
  meal: Pick<PlannedMeal, "date" | "slot"> | null,
  today: IsoDate,
): string {
  const day =
    meal &&
    (meal.date > addDays(today, 6)
      ? `on ${dayAndNumber(meal.date)}`
      : when(today, meal.date, meal.slot));
  const text = [`for ${people}`, day].filter(Boolean).join(" ");
  return minutes
    ? `${minutes} minutes, ${text}`
    : `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}

export type DishSide = { food: PlateSide["food"]; grams: number; who: string };
/** What stands beside the plates, each food once. `who` = "for Teen"; empty if it is for everybody who eats. */
export function sidesOf(
  { sides, eaterIds }: Pick<PlannedMeal, "sides" | "eaterIds">,
  eaters: { id: string; name: string }[],
): DishSide[] {
  const foods = Map.groupBy(sides, ({ food }) => food.id);
  return [...foods.values()].flatMap((same) => {
    const [first] = same;
    if (!first) return [];
    const names = eaters
      .filter(({ id }) => same.some(({ eaterId }) => eaterId === id))
      .map(({ name }) => name);
    return [
      {
        food: first.food,
        grams: same.reduce((sum, { grams }) => sum + grams, 0),
        who: names.length < eaterIds.length ? `for ${listOf(names)}` : "",
      },
    ];
  });
}

/** Beside a food of a dish. undefined = nothing to say: a pinch of something that nobody wrote down. */
export function foodRemark(need: Need): string | undefined {
  if (need.state === "home") return "at home";
  if (need.isOptional) return "optional";
  if (need.state === "buy") return "to buy";
  return isPinch(need) ? undefined : "maybe at home";
}
const isPinch = ({ grams, isOpen }: Use) => grams === null && !isOpen;

/** Below the title: "7 to buy, 5 at home, 2 maybe". It counts what the rows say. */
export function homeSummary(needs: Need[]): string {
  const said = needs.map(foodRemark);
  const count = (remark: string) => said.filter((one) => one === remark).length;
  const [buy, home, maybe] = [
    count("to buy"),
    count("at home"),
    count("maybe at home"),
  ];
  if (buy === 0 && isAllAtHome(needs)) return "All at home";
  return [
    buy ? `${buy} to buy` : null,
    home ? `${home} at home` : null,
    maybe ? `${maybe} maybe${home ? "" : " at home"}` : null,
  ]
    .filter(Boolean)
    .join(", ");
}
