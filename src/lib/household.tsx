"use client";

import { createContext, type ReactNode, useContext } from "react";
import type { RecipeUnits } from "@/domain/recipe-units";
import type { IsoDate } from "@/lib/dates";
import { useToday } from "@/lib/use-today";

export type Eater = {
  id: string;
  name: string;
  /** "floor": the targets are lowest amounts, never a maximum. */
  targetMode: "range" | "floor";
  /** The account this person signs in with, if any. */
  userId: string | null;
};
export type Store = { id: string; name: string; position: number };
export type Household = {
  id: string;
  timezone: string;
  cooldownDays: number;
  /** How recipes and plates show their weights. */
  recipeUnits: RecipeUnits;
  /** In the order they are always shown. */
  eaters: Eater[];
  stores: Store[];
  /** The signed-in account. */
  userId: string;
};

const HouseholdContext = createContext<(Household & { today: IsoDate }) | null>(
  null,
);

/** Loaded once by the signed-in layout. Call router.refresh() after changing any of it. */
export function HouseholdProvider({
  household,
  serverToday,
  children,
}: {
  household: Household;
  serverToday: IsoDate;
  children: ReactNode;
}) {
  const today = useToday(serverToday, household.timezone);
  return (
    <HouseholdContext value={{ ...household, today }}>
      {children}
    </HouseholdContext>
  );
}

/** The people, shops and time zone, and `today`: the household's date, which moves on at midnight. */
export function useHousehold() {
  const household = useContext(HouseholdContext);
  if (!household) throw new Error("useHousehold needs the signed-in layout");
  return household;
}
