"use client";

import { FoodNutrition } from "@/features/nutrition/nutrition-section";
import { NotLoaded } from "@/features/recipes/not-loaded";
import { useHousehold } from "@/lib/household";
import { useRefetchOnChange } from "@/lib/live-query";
import { BackBar, Page } from "@/ui/page";
import { CheckRow, Choices, Row } from "@/ui/row";
import { Sheet } from "@/ui/sheet";
import { amountText, rowText } from "./amounts";
import { LevelSheet } from "./level-sheet";
import { agoText, daysSince, isThere, PLACES, type StockRow } from "./stock";
import { useHeld, useSheet } from "./use-sheet";
import { type FoodPage, useFood, useSetFood } from "./use-stock";

const TABLES = ["stock_items"] as const;

/** One food: how much there is, where it is bought and kept, "Always keep", and its closed Nutrition section. */
export function FoodScreen({ productId }: { productId: string }) {
  const { data, isError, isPaused, refetch } = useFood(productId);
  useRefetchOnChange("kitchen", TABLES);
  const rename = useSheet<string>();
  return (
    <Page>
      <BackBar href="/home">
        {data ? (
          <button
            type="button"
            className="link"
            onClick={() => rename.show(data.food.name)}
          >
            Rename
          </button>
        ) : null}
      </BackBar>
      {data === undefined && (isError || isPaused) ? (
        <NotLoaded retry={() => refetch()} />
      ) : null}
      {data === null ? (
        <p className="pl-axis text-soft">This food is no longer here.</p>
      ) : null}
      {data ? (
        <>
          <Facts page={data} />
          <FoodNutrition productId={productId} />
          <RenameSheet
            productId={productId}
            name={rename.about ?? ""}
            open={rename.open}
            onClose={rename.close}
          />
        </>
      ) : null}
    </Page>
  );
}

function Facts({ page }: { page: FoodPage }) {
  const { food, brand, location, isStaple, storeId } = page;
  const { today, timezone, stores } = useHousehold();
  const setFood = useSetFood(food.id);
  const level = useSheet<StockRow>();
  const choice = useSheet<"shop" | "place">();
  const shop = stores.find((store) => store.id === storeId);
  const seen = (row: StockRow) =>
    row.state
      ? `seen ${agoText(daysSince(row.state.last_seen_at, today, timezone))}`
      : null;
  const rows = useHeld(page.rows, level.open);
  const there = PLACES.flatMap((place) =>
    rows.filter((row) => row.location === place.location && isThere(row)),
  );
  const gone = rows.find((row) => row.location === location);
  const nowhere: StockRow = gone ?? {
    food,
    location,
    state: null,
    isLow: false,
    isStale: false,
  };
  const placeName = (of: string) =>
    PLACES.find((place) => place.location === of)?.name;
  return (
    <>
      <div className="pl-axis">
        <h1>{food.name}</h1>
        {brand ? <p className="pt-1.5 text-soft">{brand}</p> : null}
      </div>
      <section className="section">
        {there.map((row) => {
          const { amount } = rowText(row);
          // "2" and "bunches in the fridge", if "2 bunches" does not fit.
          const word = amountText(row).slice(amount.length).trim();
          return (
            <Row
              key={row.location}
              left={amount}
              note={amount ? seen(row) : null}
              action={amount ? undefined : "How much?"}
              onClick={() => level.show(row)}
            >
              {word ? `${word} in` : "In"} the{" "}
              {placeName(row.location)?.toLowerCase()}
            </Row>
          );
        })}
        {there.length === 0 ? (
          <Row note={seen(nowhere)} onClick={() => level.show(nowhere)}>
            Not at home
          </Row>
        ) : null}
        <Row
          note={shop ? "usual shop" : undefined}
          onClick={() => choice.show("shop")}
        >
          {shop?.name ?? "No usual shop"}
        </Row>
        <Row note="usual place" onClick={() => choice.show("place")}>
          {placeName(location)}
        </Row>
        <CheckRow
          checked={isStaple}
          onToggle={() => setFood({ isStaple: !isStaple })}
        >
          Always keep
        </CheckRow>
      </section>
      <LevelSheet row={level.about} open={level.open} onClose={level.close} />
      <Sheet
        open={choice.open}
        onClose={choice.close}
        title={choice.about === "shop" ? "Usual shop" : "Usual place"}
      >
        <Choices label={choice.about === "shop" ? "Usual shop" : "Usual place"}>
          {choice.about === "shop"
            ? stores.map((store) => (
                <CheckRow
                  key={store.id}
                  role="radio"
                  checked={store.id === storeId}
                  onToggle={() => {
                    setFood({ storeId: store.id });
                    choice.close();
                  }}
                >
                  {store.name}
                </CheckRow>
              ))
            : PLACES.map((place) => (
                <CheckRow
                  key={place.location}
                  role="radio"
                  checked={place.location === location}
                  onToggle={() => {
                    setFood({ location: place.location });
                    choice.close();
                  }}
                >
                  {place.name}
                </CheckRow>
              ))}
        </Choices>
      </Sheet>
    </>
  );
}

function RenameSheet({
  productId,
  name,
  open,
  onClose,
}: {
  productId: string;
  name: string;
  open: boolean;
  onClose: () => void;
}) {
  const setFood = useSetFood(productId);
  return (
    <Sheet open={open} onClose={onClose} title="Rename" closeLabel="Cancel">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const next = new FormData(event.currentTarget).get("name");
          if (typeof next !== "string" || !next.trim()) return;
          if (next.trim() !== name) setFood({ name: next.trim() });
          onClose();
        }}
      >
        <div className="field">
          <span className="left" />
          <input
            name="name"
            aria-label="Name"
            defaultValue={name}
            maxLength={120}
            autoComplete="off"
            enterKeyHint="done"
          />
        </div>
        <div className="section">
          <button type="submit" className="main">
            Save
          </button>
        </div>
      </form>
    </Sheet>
  );
}
