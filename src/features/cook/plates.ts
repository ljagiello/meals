// What goes on which plate: foods down, people across. Pure.
import type { Unit } from "@/domain/drafts";
import { toGrams } from "@/domain/normalize";
import { plateText, type RecipeUnits } from "@/domain/recipe-units";
import { amountText } from "@/domain/step-text";

export type PlatePart = {
  id: string;
  /** The part of the recipe it is cooked from; null if that part was removed since. */
  recipePartId: string | null;
  name: string;
  /** How much of the recipe's own amount is cooked. */
  factor: number;
  /** The whole pot. */
  cookedG: number;
  isWeighed: boolean;
  /** The weight the recipe remembers for its own amount. */
  rememberedG: number | null;
  /** One cooked piece, for food served whole. */
  pieceG: number | null;
  /** Person -> cooked grams. */
  grams: Record<string, number>;
};
export type PlateSide = {
  eaterId: string;
  grams: number;
  food: {
    id: string;
    name: string;
    pieceG: number | null;
    densityGPerMl: number | null;
    measures: { unit: Unit; grams: number }[];
  };
};
export type PlateRow = { id: string; name: string; cells: string[] };

const share = (grams: number, units: RecipeUnits) =>
  grams > 0 ? plateText(grams, units) : "";

/**
 * One cooked piece: the pot divided by the pieces in it. The saved weight of a piece does not help, it includes the peel. The planner has
 * the same rule: one food counted in pieces makes up the part, give or take some butter.
 */
export function onePieceG(
  lines: { quantity: number | null; unit: string; grams: number | null }[],
  factor: number,
  cookedG: number,
): number | null {
  const total = lines.reduce((sum, { grams }) => sum + (grams ?? 0), 0);
  const counted = lines.find(
    ({ unit, grams }) => unit === "piece" && (grams ?? 0) >= 0.8 * total,
  );
  const pieces = (counted?.quantity ?? 0) * factor;
  return pieces > 0 && cookedG > 0 ? cookedG / pieces : null;
}

/** Whole pieces only if every plate comes out at whole pieces; two eggs and "85 g of egg" in one row help nobody. */
function inPieces(part: PlatePart): boolean {
  const { pieceG } = part;
  if (!pieceG) return false;
  const pieces = Object.values(part.grams).map((grams) => grams / pieceG);
  return (
    pieces.some((n) => n > 0) &&
    pieces.every((n) => Math.abs(n - Math.round(n)) <= 0.1)
  );
}

const HOUSEHOLD_UNITS: Unit[] = ["glass", "cup", "slice", "scoop", "pack"];

/** "1 glass" rather than 250 g, where the food has such a measure and the amount fits it. */
export function sideText(
  grams: number,
  food: PlateSide["food"],
  units: RecipeUnits,
): string {
  const near = (one: number) => {
    const halves = Math.round((grams / one) * 2) / 2;
    return halves > 0 && Math.abs(halves * one - grams) <= 0.08 * grams
      ? halves
      : null;
  };
  if (food.pieceG) {
    const count = near(food.pieceG);
    if (count !== null) return amountText(count, "piece");
  }
  // A density alone means a liquid: it goes into a glass.
  const fitting = HOUSEHOLD_UNITS.filter(
    (unit) =>
      food.measures.some((measure) => measure.unit === unit) ||
      (unit === "glass" && food.densityGPerMl !== null),
  );
  for (const unit of fitting) {
    const measured = food.measures.find((measure) => measure.unit === unit);
    const one =
      measured?.grams ??
      toGrams(1, unit, { measures: [], densityGPerMl: food.densityGPerMl })
        ?.grams;
    const count = one ? near(one) : null;
    if (count !== null) return amountText(count, unit);
  }
  return share(grams, units);
}

/** One row per part, then one per side. `eaterIds` = the columns. */
export function plateRows(
  parts: PlatePart[],
  sides: PlateSide[],
  eaterIds: string[],
  units: RecipeUnits,
): PlateRow[] {
  const foods = new Map(sides.map(({ food }) => [food.id, food]));
  return [
    ...parts.map((part) => {
      const whole = inPieces(part);
      return {
        id: part.id,
        name: part.name,
        cells: eaterIds.map((id) => {
          const grams = part.grams[id] ?? 0;
          return whole && part.pieceG && grams > 0
            ? String(Math.round(grams / part.pieceG))
            : share(grams, units);
        }),
      };
    }),
    ...[...foods.values()].map((food) => ({
      id: food.id,
      name: food.name,
      cells: eaterIds.map((id) => {
        const side = sides.find(
          (one) => one.eaterId === id && one.food.id === food.id,
        );
        return side ? sideText(side.grams, food, units) : "";
      }),
    })),
  ];
}

/** The pot was weighed: everybody keeps their share. Same rule as weigh_component() in the database: only the screen rounds. */
export function weighed(part: PlatePart, cookedG: number): PlatePart {
  const by = cookedG / part.cookedG;
  return {
    ...part,
    cookedG,
    isWeighed: true,
    rememberedG: cookedG / part.factor,
    pieceG: part.pieceG && part.pieceG * by,
    grams: Object.fromEntries(
      Object.entries(part.grams).map(([id, grams]) => [id, grams * by]),
    ),
  };
}
