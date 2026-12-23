"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Location, NutritionSource, StockAmount } from "@/domain/drafts";
import { productJson, stockJson } from "@/domain/rpc";
import { newFood } from "@/features/imports/food-facts";
import { type IsoDate, planDates } from "@/lib/dates";
import { useHousehold } from "@/lib/household";
import { useSettle } from "@/lib/live-query";
import { failureText } from "@/lib/outcome";
import { createClient } from "@/lib/supabase/client";
import { useToast } from "@/ui/toast";
import type { SavedFood } from "./foods";
import {
  afterSet,
  type FoodInfo,
  type Need,
  type StockRow,
  type StockState,
} from "./stock";

const KITCHEN = ["kitchen"] as const;
const STOCK = ["kitchen", "stock"] as const;
/** Two weeks: more than anybody plans at once. */
const PLANNED_DAYS = 14;

type Kitchen = {
  rows: StockRow[];
  needs: Map<string, Need>;
  notNeeded: Set<string>;
};

const STATE =
  "product_id, location, amount, unit, level, pack_g, is_rough, at_least_g, needs_check, last_seen_at, counted_at";
const FOOD =
  "id, name, aisle, food_group, pack_g, piece_g, density_g_per_ml" as const;

type FoodColumns = {
  id: string;
  name: string;
  aisle: string;
  food_group: string;
  pack_g: number | null;
  piece_g: number | null;
  density_g_per_ml: number | null;
};
const foodInfo = (p: FoodColumns): FoodInfo => ({
  id: p.id,
  name: p.name,
  aisle: p.aisle,
  foodGroup: p.food_group,
  packG: p.pack_g,
  pieceG: p.piece_g,
  densityGPerMl: p.density_g_per_ml,
});

/** The columns that restore_stock() reads, and nothing else. */
const stateOf = (row: StockState): StockState => ({
  amount: row.amount,
  unit: row.unit,
  level: row.level,
  pack_g: row.pack_g,
  is_rough: row.is_rough,
  at_least_g: row.at_least_g,
  needs_check: row.needs_check,
  last_seen_at: row.last_seen_at,
  counted_at: row.counted_at,
});

async function loadStock(productId?: string) {
  const supabase = createClient();
  let stock = supabase
    .from("stock_items")
    .select(`id, ${STATE}, products!inner(${FOOD})`)
    .is("products.archived_at", null);
  let judged = supabase.from("stock_amounts").select("id, is_low, is_stale");
  if (productId) {
    stock = stock.eq("product_id", productId);
    judged = judged.eq("product_id", productId);
  }
  const [items, flags] = await Promise.all([stock, judged]);
  if (items.error) throw items.error;
  if (flags.error) throw flags.error;
  const flag = new Map(flags.data.map((row) => [row.id, row]));
  return items.data.map(
    (item): StockRow => ({
      food: foodInfo(item.products),
      location: item.location as Location,
      state: stateOf(item),
      isLow: flag.get(item.id)?.is_low ?? false,
      isStale: flag.get(item.id)?.is_stale ?? false,
    }),
  );
}

async function loadKitchen(today: IsoDate): Promise<Kitchen> {
  const supabase = createClient();
  // It also takes the food of past meals out of the kitchen, so it goes first.
  const needs = await supabase.rpc("home_check", {
    p_dates: planDates(today, PLANNED_DAYS),
  });
  if (needs.error) throw needs.error;
  const [rows, bought] = await Promise.all([
    loadStock(),
    supabase
      .from("shopping_lines")
      .select("product_id")
      .not("checked_at", "is", null)
      .eq("is_needed", false),
  ]);
  if (bought.error) throw bought.error;
  return {
    rows,
    needs: new Map(
      needs.data.map((need) => [
        need.product_id,
        { needG: need.need_g, state: need.state },
      ]),
    ),
    notNeeded: new Set(
      bought.data.flatMap((line) => (line.product_id ? [line.product_id] : [])),
    ),
  };
}

export function useKitchen() {
  const { today } = useHousehold();
  return useQuery({
    queryKey: [...STOCK, today],
    queryFn: () => loadKitchen(today),
    placeholderData: (old) => old, // after midnight the food stays on the screen while it is fetched again
  });
}

/** Every food the household has saved, with the names that led to it before. */
export const useSavedFoods = () =>
  useQuery({
    queryKey: [...KITCHEN, "foods"],
    queryFn: async (): Promise<SavedFood[]> => {
      const { data, error } = await createClient()
        .from("products")
        .select(
          "id, name, location, barcode, nutrition_source, protein_g, carbs_g, fat_g, product_aliases(alias)",
        )
        .is("archived_at", null)
        .eq("never_buy", false)
        .order("name");
      if (error) throw error;
      return data.map((food) => ({
        id: food.id,
        name: food.name,
        location: food.location as Location,
        aliases: food.product_aliases.map((row) => row.alias),
        barcode: food.barcode,
        source: food.nutrition_source as NutritionSource,
        per100g:
          food.protein_g === null ||
          food.carbs_g === null ||
          food.fat_g === null
            ? null
            : {
                proteinG: food.protein_g,
                carbsG: food.carbs_g,
                fatG: food.fat_g,
              },
      }));
    },
  });

export type FoodPage = {
  food: FoodInfo;
  brand: string | null;
  /** Where it is put away. */
  location: Location;
  isStaple: boolean;
  /** The shop of the last purchase or the last choice. */
  storeId: string | null;
  rows: StockRow[];
};

export const foodKey = (productId: string) =>
  [...KITCHEN, "food", productId] as const;

/** null = there is no such food. */
export const useFood = (productId: string) =>
  useQuery({
    queryKey: foodKey(productId),
    queryFn: async (): Promise<FoodPage | null> => {
      if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(productId))
        return null;
      const [product, rows] = await Promise.all([
        createClient()
          .from("products")
          .select(
            `${FOOD}, brand, location, is_staple, product_stores(store_id, last_used_at)`,
          )
          .eq("id", productId)
          .order("last_used_at", {
            referencedTable: "product_stores",
            ascending: false,
          })
          .limit(1, { referencedTable: "product_stores" })
          .maybeSingle(),
        loadStock(productId),
      ]);
      if (product.error) throw product.error;
      const { data } = product;
      if (!data) return null;
      return {
        food: foodInfo(data),
        brand: data.brand,
        location: data.location as Location,
        isStaple: data.is_staple,
        storeId: data.product_stores[0]?.store_id ?? null,
        rows,
      };
    },
  });

const samePlace = (a: StockRow, b: StockRow): boolean =>
  a.food.id === b.food.id && a.location === b.location;

type Change = {
  /** The food and its place, as the screen showed it. */
  row: StockRow;
  amount: StockAmount;
  /** A food that does not exist yet. */
  isNew?: boolean;
  /** What the message says: "Milk: low". */
  text: string;
};

/** Says how much of a food is there. Shows at once, offers Undo, and Undo brings back exactly what was known before. */
export function useSetStock() {
  const client = useQueryClient();
  const settle = useSettle("kitchen");
  const toast = useToast();

  /** Writes one row into everything that is on a screen. */
  const show = (row: StockRow) => {
    const put = (rows: StockRow[]) => [
      ...rows.filter((other) => !samePlace(other, row)),
      ...(row.state ? [row] : []),
    ];
    client.setQueriesData<Kitchen>(
      { queryKey: STOCK },
      (old) => old && { ...old, rows: put(old.rows) },
    );
    client.setQueryData<FoodPage | null>(
      foodKey(row.food.id),
      (old) => old && { ...old, rows: put(old.rows) },
    );
  };
  const shared = {
    mutationKey: ["kitchen"],
    scope: { id: "kitchen" },
    onError: (error: Error) => toast({ text: failureText(error) }),
    // Not waited for: the next tap is sent at once.
    onSettled: () => void settle(),
  };

  const undo = useMutation({
    ...shared,
    mutationFn: async ({
      change,
      set,
    }: {
      change: Change;
      set: StockState;
    }) => {
      const supabase = createClient();
      const { row, isNew } = change;
      const { data, error } = await supabase.rpc("restore_stock", {
        p_product_id: row.food.id,
        p_location: row.location,
        p_set: { amount: set.amount, level: set.level },
        p_was: row.state,
      });
      if (error) throw error;
      if (data && isNew) {
        const removed = await supabase
          .from("products")
          .delete()
          .eq("id", row.food.id);
        if (removed.error) throw removed.error;
      }
      return data;
    },
    onMutate: async ({ change }) => {
      await client.cancelQueries({ queryKey: KITCHEN });
      show(change.row);
    },
    onSuccess: (done) => {
      if (!done)
        toast({ text: "This food was just changed on the other phone." });
    },
  });

  const set = useMutation({
    ...shared,
    mutationFn: async ({ row, amount, isNew }: Change) => {
      const supabase = createClient();
      if (isNew) {
        const { error } = await supabase.rpc("save_product", {
          p: productJson(
            newFood({
              id: row.food.id,
              name: row.food.name,
              location: row.location,
            }),
          ),
        });
        if (error) throw error;
      }
      const { error } = await supabase.rpc("set_stock", {
        p: [
          stockJson({
            productId: row.food.id,
            location: row.location,
            amount,
            needsCheck: false,
            isStaple: null,
          }),
        ],
      });
      if (error) throw error;
    },
    onMutate: async (change) => {
      const { row, amount, text } = change;
      await client.cancelQueries({ queryKey: KITCHEN });
      const after = afterSet(row, amount, new Date().toISOString());
      show({
        ...row,
        state: after,
        isLow: after.level === "low",
        isStale: false,
      });
      toast({ text, undo: () => undo.mutate({ change, set: after }) });
    },
  });
  return set.mutate;
}

export type FoodChange = {
  name?: string;
  location?: Location;
  isStaple?: boolean;
  storeId?: string;
};

/** Name, place, usual shop and "Always keep" of one food. Each of them changes back with the same tap, so there is no Undo. */
/** Another food has this name already. Final: sending it again cannot help. */
class NameTaken extends Error {
  readonly code = "23505";
}

export function useSetFood(productId: string) {
  const client = useQueryClient();
  const settle = useSettle("kitchen");
  const toast = useToast();
  return useMutation({
    mutationKey: ["kitchen"],
    scope: { id: "kitchen" },
    mutationFn: async (change: FoodChange) => {
      const { error } = await createClient().rpc("set_food", {
        p_product_id: productId,
        p: {
          ...(change.name && { name: change.name }),
          ...(change.location && { location: change.location }),
          ...(change.storeId && { store_id: change.storeId }),
          ...(change.isStaple !== undefined && { is_staple: change.isStaple }),
        },
      });
      if (error?.message === "name taken")
        throw new NameTaken(`You already have ${error.details}.`);
      if (error) throw error;
    },
    onMutate: async (change) => {
      await client.cancelQueries({ queryKey: KITCHEN });
      client.setQueryData<FoodPage | null>(
        foodKey(productId),
        (old) =>
          old && {
            ...old,
            food: { ...old.food, name: change.name ?? old.food.name },
            location: change.location ?? old.location,
            isStaple: change.isStaple ?? old.isStaple,
            storeId: change.storeId ?? old.storeId,
          },
      );
    },
    onError: (error) =>
      toast({
        text: error instanceof NameTaken ? error.message : failureText(error),
      }),
    // Not waited for: the next tap is sent at once.
    onSettled: () => void settle(),
  }).mutate;
}
