"use client";

import Link from "next/link";
import { OpenImports } from "@/features/imports/open-imports";
import { NotLoaded } from "@/features/recipes/not-loaded";
import { useHousehold } from "@/lib/household";
import { useRefetchOnChange } from "@/lib/live-query";
import { Columns, Heading, Page } from "@/ui/page";
import { Row } from "@/ui/row";
import { AddFood } from "./add-food";
import { rowText } from "./amounts";
import { LevelSheet } from "./level-sheet";
import { homeSections, type StockRow } from "./stock";
import { useHeld, useSheet } from "./use-sheet";
import { useKitchen } from "./use-stock";

const TABLES = ["stock_items", "shopping_items", "planned_meals"] as const;

/** What there is: food to use soon, then the fridge, the freezer and the cupboard. */
export function HomeScreen() {
  const { today, timezone } = useHousehold();
  const { data: latest, isError, isPaused, refetch } = useKitchen();
  useRefetchOnChange("kitchen", TABLES);
  const level = useSheet<StockRow>();
  const data = useHeld(latest, level.open);
  const sections = data
    ? homeSections(data.rows, data.needs, data.notNeeded, today, timezone)
    : [];
  return (
    <Page tabs wide>
      <Columns>
        <div className="pt-7 pl-axis wide:pt-0">
          <Link className="main" href="/home/photos">
            Photograph food
          </Link>
        </div>
        <div className="wide:pt-1">
          <AddFood />
        </div>
      </Columns>
      <OpenImports kind="stock" />
      {!data && (isError || isPaused) ? (
        <NotLoaded retry={() => refetch()} />
      ) : null}
      {data && sections.length === 0 ? (
        <p className="pt-6 pl-axis text-soft">No food here yet.</p>
      ) : null}
      <Columns longEnd>
        {sections.map(({ name, lines }) => (
          <section className="section" key={name} aria-label={name}>
            <Heading>{name}</Heading>
            {lines.map(({ row, ask, note }) => {
              const { amount, name } = rowText(row);
              return (
                <Row
                  key={`${row.food.id} ${row.location}`}
                  left={amount}
                  note={amount ? note : null}
                  action={
                    amount ? ask && "Still there?" : "How much?" // one question at a time, and its sheet has "Gone", too
                  }
                  onClick={() => level.show(row)}
                >
                  {name}
                </Row>
              );
            })}
          </section>
        ))}
      </Columns>
      <LevelSheet
        row={level.about}
        open={level.open}
        onClose={level.close}
        link
      />
    </Page>
  );
}
