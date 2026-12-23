import { redirect } from "next/navigation";
import { BackBar, Page } from "@/ui/page";
import { Row } from "@/ui/row";
import { DayMeals } from "./day-meals";
import { calories, fullDay, grams } from "./format";
import { KeepFresh } from "./keep-fresh";
import { loadDay, readAddress } from "./load-nutrition";
import { People } from "./parts";
import { dayHref, nutritionHref } from "./period";

/** One past day of one person: its meals, then the sum. */
export async function NutritionDay({
  params,
  query,
}: {
  params: PageProps<"/nutrition/[date]">["params"];
  query: PageProps<"/nutrition/[date]">["searchParams"];
}) {
  const { date } = await params;
  const { eaters, person, period, today } = await readAddress(await query);
  const place = { person: person.id, ...period };
  const day = await loadDay(person, date, today);
  if (!day) redirect(nutritionHref(place, today));
  const { meals, total } = day;

  return (
    <Page>
      <KeepFresh />
      <BackBar href={nutritionHref(place, today)} />
      <h1 className="pt-2">{fullDay(date)}</h1>
      <People
        eaters={eaters}
        current={person.id}
        hrefFor={(id) => dayHref(date, { ...place, person: id })}
      />
      <section className="pt-2.5">
        {meals.length > 0 ? (
          <DayMeals meals={meals} />
        ) : (
          <h2>Nothing known about this day</h2>
        )}
      </section>
      {total.proteinG !== null ? (
        <section className="section">
          <Row
            left={grams(total.proteinG, total.atLeast)}
            note={
              total.estimated &&
              total.proteinLow !== null &&
              total.proteinHigh !== null
                ? `Estimate, ${Math.round(total.proteinLow)} to ${grams(total.proteinHigh)}`
                : undefined
            }
          >
            Protein
          </Row>
          {total.kcal !== null ? (
            <Row left={calories(total.kcal, total.atLeast)}>Calories</Row>
          ) : null}
          {total.carbsG !== null ? (
            <Row
              left={grams(total.carbsG, total.atLeast)}
              note={total.fiberPartial ? "fiber not stated" : undefined}
            >
              Carbs
            </Row>
          ) : null}
          {total.fatG !== null ? (
            <Row left={grams(total.fatG, total.atLeast)}>Fat</Row>
          ) : null}
          {total.atLeast ? (
            <p className="small pl-axis">
              + At least:{" "}
              {meals.some((meal) => meal.atLeast)
                ? "some food has no nutrition yet"
                : "not every meal is known"}
            </p>
          ) : null}
        </section>
      ) : null}
    </Page>
  );
}
