// Which planned meal the page of a dish is about, and what its foods say beside their names. Pure.
import { isAllAtHome, type Need, type Use } from "@/domain/needs";
import type { PlannedMeal } from "@/features/cook/planned-meal";
import type { PlateSide } from "@/features/cook/plates";
import { dayAndNumber, listOf, longDay, when } from "@/features/meals/words";
import { addDays, type IsoDate } from "@/lib/dates";

/** `meals` = the planned meals with this dish from today on, in their order. `asked` = the one a link names. */
export function mealOfDish(
  meals: PlannedMeal[],
  asked: string | null,
  today: IsoDate,
): PlannedMeal | null {
  return (
    meals.find(({ id }) => id === asked) ??
    meals.find(({ date, slot }) => date === today && slot === "dinner") ??
    meals.find(({ leftoverOf, isEaten }) => !leftoverOf && !isEaten) ??
    null
  );
}

type Day = Pick<PlannedMeal, "date" | "slot">;
/** "tonight", "Saturday". A day more than a week away has its number, because there is a Saturday before it. */
const dayOf = (today: IsoDate, { date, slot }: Day): string => {
  if (date === today) return when(today, date, slot);
  return date > addDays(today, 6) ? dayAndNumber(date) : longDay(date);
};

/** Stands where else is said what is to buy: "Leftovers from Thursday". */
export const leftoversFrom = (pot: Day, today: IsoDate): string =>
  `Leftovers from ${dayOf(today, pot)}`;

/** "45 minutes, for 3 on Saturday" */
export function forWhom(
  minutes: number | null,
  people: number,
  meal: Day | null,
  today: IsoDate,
): string {
  const day =
    meal && `${meal.date === today ? "" : "on "}${dayOf(today, meal)}`;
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
