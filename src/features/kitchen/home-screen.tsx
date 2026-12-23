"use client";

import Link from "next/link";
import { OpenImports } from "@/features/imports/open-imports";
import { NotLoaded } from "@/features/recipes/not-loaded";
import { useHousehold } from "@/lib/household";
import { useRefetchOnChange } from "@/lib/live-query";
import { Heading, Page } from "@/ui/page";
import { Row } from "@/ui/row";
import { AddFood } from "./add-food";
import { LevelSheet } from "./level-sheet";
import { amountText, homeSections, type StockRow } from "./stock";
import { useSheet } from "./use-sheet";
import { useKitchen } from "./use-stock";

const TABLES = ["stock_items", "shopping_items", "planned_meals"] as const;

/** What there is: food to use soon, then the fridge, the freezer and the cupboard. */
export function HomeScreen() {
  const { today, timezone } = useHousehold();
  const { data, isError, isPaused, refetch } = useKitchen();
  useRefetchOnChange("kitchen", TABLES);
  const level = useSheet<StockRow>();
  const sections = data
    ? homeSections(data.rows, data.needs, data.notNeeded, today, timezone)
    : [];
  return (
    <Page tabs>
      <div className="pt-7 pl-axis">
        <Link className="main" href="/home/photos">
          Photograph food
        </Link>
      </div>
      <AddFood rows={data?.rows ?? []} />
      <OpenImports kind="stock" />
      {!data && (isError || isPaused) ? (
        <div className="pt-6">
          <NotLoaded retry={() => refetch()} />
        </div>
      ) : null}
      {data && sections.length === 0 ? (
        <p className="pt-6 pl-axis text-soft">No food here yet.</p>
      ) : null}
      {sections.map(({ name, lines }) => (
        <section className="section" key={name} aria-label={name}>
          <Heading>{name}</Heading>
          {lines.map(({ row, ask, note }) => (
            <Row
              key={`${row.food.id} ${row.location}`}
              left={amountText(row)}
              note={note}
              action={ask ? "Still there?" : undefined}
              onClick={() => level.show(row)}
            >
              {row.food.name}
            </Row>
          ))}
        </section>
      ))}
      <LevelSheet
        row={level.about}
        open={level.open}
        onClose={level.close}
        link
      />
    </Page>
  );
}
