import type { Route } from "next";
import Link from "next/link";
import { BackBar, Page } from "@/ui/page";
import { BarsKey, MonthBars, WeekBars } from "./bars";
import { FoodsWithoutNutrition } from "./foods-without-nutrition";
import { calories, dates, grams } from "./format";
import { KeepFresh } from "./keep-fresh";
import { loadNutrition, readAddress } from "./load-nutrition";
import { Fact, People } from "./parts";
import { around, nutritionHref, type Period, periodOf } from "./period";
import {
  averages,
  coverage,
  isKnown,
  PAST_DAYS_NEEDED,
  shares,
  usualRange,
} from "./summary";
import { inEffect, isStartingValue } from "./targets";

/** What was collected quietly, for one person and one week or month. Everything is an address, so the page is drawn on the server. */
export async function Nutrition({
  query,
}: {
  query: PageProps<"/nutrition">["searchParams"];
}) {
  const { eaters, person, period, today } = await readAddress(await query);
  const data = await loadNutrition(person, period);
  const { days, shown, slots, sources, targets } = data;
  const average = averages(shown);
  const { earlier, later } = around(period, today, data.firstDate);
  const to = (next: Partial<Period> & { person?: string }): Route =>
    nutritionHref({ person: person.id, ...period, ...next }, today);
  const other = period.range === "week" ? "month" : "week";

  const goal = isStartingValue(targets)
    ? null
    : inEffect(targets, later ? period.to : today);
  const usual = usualRange(days);
  const pastDays = days.filter(isKnown).length;
  // For somebody whose targets are lowest amounts: plain numbers, nothing to compare them with.
  const comparison =
    person.targetMode === "floor"
      ? null
      : [
          usual
            ? `Usually ${usual.low} to ${usual.high} g.`
            : `${pastDays} past ${pastDays === 1 ? "day" : "days"} so far. A usual range needs ${PAST_DAYS_NEEDED}.`,
          goal ? `${person.name}’s own goal is ${grams(goal.proteinG)}.` : null,
        ]
          .filter(Boolean)
          .join(" ");
  const { atLeast } = average;
  const where = shares(sources);
  const count = coverage(slots);

  return (
    <Page>
      <KeepFresh />
      <BackBar href="/">
        <Link
          className="link"
          href={nutritionHref(
            {
              person: person.id,
              ...periodOf({ range: other, from: period.from }, today),
            },
            today,
          )}
        >
          {other === "month" ? "Month" : "Week"}
        </Link>
      </BackBar>
      <h1 className="pt-2">Nutrition</h1>
      <People
        eaters={eaters}
        current={person.id}
        hrefFor={(id) => to({ person: id })}
      />

      <section className="pt-2.5">
        {average.proteinG !== null ? (
          <>
            <h2>
              {atLeast ? "At least " : ""}
              {grams(average.proteinG)} of protein a day
            </h2>
            {comparison ? <p className="small">{comparison}</p> : null}
            {period.range === "week" ? (
              <WeekBars days={shown} person={person.id} period={period} />
            ) : (
              <MonthBars
                days={shown}
                person={person.id}
                period={period}
                today={today}
              />
            )}
            <BarsKey days={shown} />
          </>
        ) : data.firstDate !== null && data.firstDate < today ? (
          <h2>Nothing known about these days</h2>
        ) : (
          <>
            <h2>No past days yet</h2>
            <Link className="link" href="/">
              Plan more days
            </Link>
          </>
        )}
        {average.proteinG !== null || earlier || later ? (
          <div className="grid min-h-[52px] grid-cols-[1fr_auto_1fr] items-center">
            {earlier ? (
              <Link
                className="link justify-self-start"
                href={to(earlier)}
                scroll={false}
              >
                Earlier
              </Link>
            ) : (
              <span />
            )}
            <span className="small">{dates(period.from, period.to)}</span>
            {later ? (
              <Link
                className="link justify-end justify-self-end"
                href={to(later)}
                scroll={false}
              >
                Later
              </Link>
            ) : null}
          </div>
        ) : null}
      </section>

      {average.kcal !== null ? (
        <section className="section">
          <Fact name="Calories a day">{calories(average.kcal, atLeast)}</Fact>
          {average.carbsG !== null ? (
            <Fact
              name="Carbs"
              note={average.fiberPartial ? "fiber not stated" : null}
            >
              {grams(average.carbsG, atLeast)}
            </Fact>
          ) : null}
          {average.fatG !== null ? (
            <Fact name="Fat">{grams(average.fatG, atLeast)}</Fact>
          ) : null}
        </section>
      ) : null}

      {where.length > 0 ? (
        <section className="section">
          <h2>Where the protein came from</h2>
          {where.map(({ name, percent }) => (
            <Fact key={name} name={name}>
              {percent}%
            </Fact>
          ))}
        </section>
      ) : null}

      {count.meals > 0 ? (
        <p className="small pt-[26px]">
          {count.meals === 1 ? "1 meal" : `${count.meals} meals`}:{" "}
          {[
            [count.planned, "as planned"],
            [count.changed, "changed"],
            [count.estimated, "estimated"],
            [count.unknown, "unknown"],
          ]
            .filter(([n]) => n !== 0)
            .map((part) => part.join(" "))
            .join(", ")}
          .
        </p>
      ) : null}

      <FoodsWithoutNutrition foods={data.foodsWithoutNutrition} />

      <section className="section">
        <Link className="link" href="/targets">
          What the planner uses
        </Link>
      </section>
    </Page>
  );
}
