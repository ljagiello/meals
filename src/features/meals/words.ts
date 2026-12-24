// Dates, names and remarks as the meal screens write them. Pure.
import type { Slot } from "@/domain/drafts";
import type { IsoDate } from "@/lib/dates";
import type { Eater } from "@/lib/household";
import { type Ate, ateOut, howOf, isOut } from "./eaten";
import { isEveryoneOut, type Meal } from "./meal";
import { type UsualMeal, usuallyAway } from "./planner";

const format = (date: IsoDate, how: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { ...how, timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );
const number = (date: IsoDate) => format(date, { day: "numeric" });
/** "Thursday" */
export const longDay = (date: IsoDate) => format(date, { weekday: "long" });
/** "Thu 14" */
export const shortDay = (date: IsoDate) =>
  `${format(date, { weekday: "short" })} ${number(date)}`;
/** "Thursday 14" */
export const dayAndNumber = (date: IsoDate) =>
  `${longDay(date)} ${number(date)}`;
/** "Jan 14" */
export const monthDay = (date: IsoDate) =>
  format(date, { month: "short", day: "numeric" });

/** The title of a sheet: "Thursday dinner", "Dinner tonight", "Lunch today". */
export function mealTitle(today: IsoDate, date: IsoDate, slot: Slot): string {
  if (date !== today) return `${longDay(date)} ${slot}`;
  const name = `${slot.charAt(0).toUpperCase()}${slot.slice(1)}`;
  return slot === "dinner" ? `${name} tonight` : `${name} today`;
}
/** The end of a message: "tonight", "today", "on Thursday". */
export const when = (today: IsoDate, date: IsoDate, slot: Slot): string =>
  date !== today
    ? `on ${longDay(date)}`
    : slot === "dinner"
      ? "tonight"
      : "today";

/** "Adult 1", "Adult 1 and Teen", "Adult 1, Adult 2 and Teen". */
export const listOf = (names: string[]): string =>
  names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

export const whoIsOut = (meal: Meal, eaters: Eater[]): Eater[] =>
  eaters.filter(({ id }) => isOut(meal, id));

/** Read together with the dish: "Tacos, without Teen", or "only Adult 1" if everybody else is out. */
export function outWords(out: Eater[], meal: Meal, eaters: Eater[]): string {
  const [first, ...others] = eaters.filter(({ id }) => !isOut(meal, id));
  return out.length > 1 && first && others.length === 0
    ? `only ${first.name}`
    : `without ${listOf(out.map(({ name }) => name))}`;
}

const everybody = (some: unknown[], eaters: Eater[]) =>
  some.length > 1 && some.length === eaters.length;

/** Somebody is out who usually is not, or the other way around. A lunch at school every day is no news. */
const isNews = (meal: Meal, { id }: Eater, usual: UsualMeal[]): boolean =>
  (usuallyAway(usual, id, meal.plan.date, meal.plan.slot) !== null) !==
  isOut(meal, id);

/**
 * Next to a coming meal: only what is not as usual. A lunch at school every day is no news. If anything is news, it says who is
 * out. Who is at home is said only when nobody is out, though somebody usually is.
 */
export function exceptions(
  meal: Meal,
  eaters: Eater[],
  usual: UsualMeal[],
): string {
  if (isEveryoneOut(meal)) return "";
  const [first, ...others] = eaters.filter((one) => isNews(meal, one, usual));
  if (!first) return "";
  const out = whoIsOut(meal, eaters);
  if (out.length > 0) return outWords(out, meal, eaters);
  return `${others.length > 0 ? "everyone" : first.name} at home`;
}

/** What follows the name of a person. */
const WORD: Record<Ate["how"], string> = {
  planned: "as planned",
  less: "ate less",
  more: "ate more",
  nothing: "ate nothing",
  out: "ate out",
  other: "ate something else",
};
/**
 * Next to an earlier meal: "Teen ate more". What somebody had instead stands in the sheet, and so does the rest if several people have
 * different stories, being out included: "Adult 1 and Teen ate differently".
 */
export function remarks(
  meal: Meal,
  eaters: Eater[],
  usual: UsualMeal[],
): string {
  const said = eaters.flatMap((eater) => {
    const { id, name } = eater;
    const ate = howOf(meal, id);
    if (ate && !ateOut(ate)) return [{ name, word: WORD[ate.how] }];
    // If everybody was out, the row says so already.
    return isOut(meal, id) && isNews(meal, eater, usual) && !isEveryoneOut(meal)
      ? [{ name, word: WORD.out }]
      : [];
  });
  if (said.every(({ word }) => word === WORD.out))
    return exceptions(meal, eaters, usual);
  const names = everybody(said, eaters)
    ? "everyone"
    : listOf(said.map((s) => s.name));
  const [first] = said;
  const isSame = said.every(({ word }) => word === first?.word);
  return `${names} ${isSame ? first?.word : "ate differently"}`;
}

/** What stands next to a name when a meal is opened. */
export function ateWords(meal: Meal, eaterId: string): string {
  const ate = howOf(meal, eaterId);
  if (!ate) return isOut(meal, eaterId) ? WORD.out : WORD.planned;
  if (ateOut(ate)) return WORD.out;
  return ate.how === "other" ? ate.title : WORD[ate.how];
}
