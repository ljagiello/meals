"use client";

import type { Location } from "@/domain/drafts";
import { AddField } from "@/ui/field";
import { Row } from "@/ui/row";
import { Sheet } from "@/ui/sheet";
import { capital, exactFood, type SavedFood, similarFoods } from "./foods";
import { PLACES, type StockRow, THERE } from "./stock";
import { useSheet } from "./use-sheet";
import { useSavedFoods, useSetStock } from "./use-stock";

const placeName = (location: Location) =>
  PLACES.find((place) => place.location === location)?.name.toLowerCase();

/** Types a food in without a photo. A saved food is there with one tap on "done"; otherwise the sheet asks which one, or where a new one is. */
export function AddFood({ rows }: { rows: StockRow[] }) {
  const { data: foods } = useSavedFoods();
  const setStock = useSetStock();
  const sheet = useSheet<string>();
  const typed = sheet.about ?? "";

  const add = (
    food: { id: string; name: string },
    location: Location,
    isNew = false,
  ) => {
    const known = rows.find(
      (row) => row.food.id === food.id && row.location === location,
    );
    setStock({
      row: known ?? {
        food: {
          ...food,
          aisle: "other",
          foodGroup: "other",
          packG: null,
          pieceG: null,
          densityGPerMl: null,
        },
        location,
        state: null,
        isLow: false,
        isStale: false,
      },
      amount: THERE,
      isNew,
      text: `${food.name}, in the ${placeName(location)}`,
    });
    sheet.close();
  };
  /** Where it is now, if it is anywhere; else where it is usually kept. */
  const addSaved = (food: SavedFood) =>
    add(
      food,
      rows.find((row) => row.food.id === food.id && row.state?.amount !== 0)
        ?.location ?? food.location,
    );

  return (
    <>
      <AddField
        label="Add food"
        placeholder="Add food"
        onSubmit={(text) => {
          const food = exactFood(text, foods ?? []);
          if (food) addSaved(food);
          else sheet.show(capital(text));
        }}
      />
      <Sheet
        open={sheet.open}
        onClose={sheet.close}
        title={typed}
        closeLabel="Cancel"
      >
        {similarFoods(typed, foods ?? []).map((food) => (
          <Row key={food.id} onClick={() => addSaved(food)}>
            {food.name}
          </Row>
        ))}
        <section className="section">
          <h2 className="pl-axis">Something new</h2>
          {PLACES.map(({ location }) => (
            <Row
              key={location}
              onClick={() =>
                add({ id: crypto.randomUUID(), name: typed }, location, true)
              }
            >
              In the {placeName(location)}
            </Row>
          ))}
        </section>
      </Sheet>
    </>
  );
}
