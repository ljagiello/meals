import { ComponentRole, FoodGroup, Slot } from "@/domain/drafts";
import type { Candidate } from "@/domain/rotation";
import type { IsoDate } from "@/lib/dates";
import type { createClient } from "@/lib/supabase/client";
import { guessOf } from "./meal";
import {
  type DaySlot,
  type Dish,
  type Planning,
  toPart,
  type UsualMeal,
} from "./planner";

type Client = ReturnType<typeof createClient>;

/** The usual meals elsewhere, all versions. The Meals page needs them too: it shows only exceptions. */
export async function loadUsual(supabase: Client): Promise<UsualMeal[]> {
  const { data, error } = await supabase
    .from("usual_meals")
    .select("eater_id, weekday, slot, effective_from, is_away, estimate");
  if (error) throw error;
  return data.map((row) => ({
    eaterId: row.eater_id,
    weekday: row.weekday,
    slot: Slot.parse(row.slot),
    from: row.effective_from,
    isAway: row.is_away,
    estimate: guessOf(row.estimate),
  }));
}

/** Food that spoils and that nobody keeps all the time: worth using up. */
const FRESH = new Set(["produce", "meat_fish", "dairy_eggs", "bakery"]);

async function loadDishes(supabase: Client): Promise<Dish[]> {
  const [recipes, cooked] = await Promise.all([
    supabase
      .from("recipes")
      .select(
        `id, title, short_title, servings, total_minutes, slots, archived_at, recipe_ratings (eater_id, rating),
         component_nutrition (recipe_component_id, position, name, role, raw_g, cooked_g, cooked_g_measured,
           kcal, protein_g, carbs_g, fat_g, fiber_g, fiber_partial, missing_count),
         recipe_components (id, recipe_ingredients (grams, quantity, unit,
           products (id, food_group, aisle, is_staple, nutrition_source, protein_g)))`,
      )
      .order("title"),
    supabase.from("recipe_nutrition").select("recipe_id, last_cooked_on"),
  ]);
  if (recipes.error) throw recipes.error;
  if (cooked.error) throw cooked.error;
  const last = new Map(
    cooked.data.map((row) => [row.recipe_id, row.last_cooked_on]),
  );
  return recipes.data.map((row): Dish => {
    const lines = row.recipe_components.flatMap((c) => c.recipe_ingredients);
    const proteins = new Map<string, number>();
    for (const { grams, products: food } of lines)
      proteins.set(
        food.id,
        (proteins.get(food.id) ?? 0) + (grams ?? 0) * (food.protein_g ?? 0),
      );
    const [main] = [...proteins].sort((a, b) => b[1] - a[1]);
    const sum = (key: "kcal" | "protein_g") =>
      row.component_nutrition.reduce((n, part) => n + (part[key] ?? 0), 0) /
      row.servings;
    const candidate: Candidate = {
      id: row.id,
      title: row.title,
      slots: row.slots.map((slot) => Slot.parse(slot)),
      kcal: sum("kcal"),
      proteinG: sum("protein_g"),
      mainProteinId: main && main[1] > 0 ? main[0] : null,
      ingredients: lines.map(({ products: food }) => ({
        productId: food.id,
        foodGroup: FoodGroup.parse(food.food_group),
        isFresh: FRESH.has(food.aisle) && !food.is_staple,
      })),
      lastCookedOn: last.get(row.id) ?? null,
      ratings: Object.fromEntries(
        row.recipe_ratings.map((r) => [r.eater_id, r.rating]),
      ),
    };
    return {
      candidate,
      shortTitle: row.short_title,
      minutes: row.total_minutes,
      isArchived: row.archived_at !== null,
      recipe: {
        id: row.id,
        title: row.title,
        servings: row.servings,
        parts: [...row.component_nutrition]
          .sort((a, b) => a.position - b.position)
          .map((part) =>
            toPart(
              {
                recipeComponentId: part.recipe_component_id,
                name: part.name,
                role: ComponentRole.parse(part.role),
                rawG: part.raw_g,
                cookedG: part.cooked_g,
                cookedGMeasured: part.cooked_g_measured ?? false,
                totals: {
                  kcal: part.kcal,
                  proteinG: part.protein_g,
                  carbsG: part.carbs_g,
                  fatG: part.fat_g,
                  fiberG: part.fiber_g,
                },
                fiberPartial: part.fiber_partial,
                missingCount: part.missing_count,
              },
              (
                row.recipe_components.find(
                  (c) => c.id === part.recipe_component_id,
                )?.recipe_ingredients ?? []
              ).map((line) => ({
                grams: line.grams,
                quantity: line.quantity,
                unit: line.unit,
                hasNutrition: line.products.nutrition_source !== "missing",
              })),
              row.servings,
            ),
          ),
      },
    };
  });
}

/** What is there, what may be there, what is on the list. Only to prefer dishes; what to buy is decided in the database. */
async function loadHome(supabase: Client): Promise<Planning["home"]> {
  const [stock, list] = await Promise.all([
    supabase.from("stock_amounts").select("product_id, est_g, low_g, is_stale"),
    supabase
      .from("shopping_items")
      .select("product_id, shopping_lists!inner (closed_at)")
      .is("shopping_lists.closed_at", null)
      .is("checked_at", null)
      .not("product_id", "is", null),
  ]);
  if (stock.error) throw stock.error;
  if (list.error) throw list.error;
  const home: Planning["home"] = {};
  for (const { product_id } of list.data)
    if (product_id) home[product_id] = "list";
  for (const row of stock.data) {
    if (!row.product_id || row.est_g === 0) continue;
    const isThere = !row.is_stale && (row.low_g ?? 0) > 0;
    if (isThere) home[row.product_id] = "have";
    else home[row.product_id] ??= "check";
  }
  return home;
}

/** Everything the planner needs except the days themselves. */
export async function loadKnowledge(
  supabase: Client,
  today: IsoDate,
): Promise<Omit<Planning, "daySlots">> {
  const [dishes, usual, home, targets, sides, reactions] = await Promise.all([
    loadDishes(supabase),
    loadUsual(supabase),
    loadHome(supabase),
    supabase
      .from("eater_targets")
      .select(
        "eater_id, effective_from, kcal_min, kcal_target, kcal_max, protein_g",
      ),
    supabase
      .from("products")
      .select(
        "id, name, food_group, booster_g, is_supplement, kcal, protein_g, carbs_g, fat_g",
      )
      .not("booster_g", "is", null)
      .is("archived_at", null)
      .eq("never_buy", false),
    supabase.from("reactions").select().gte("until_date", today),
  ]);
  if (targets.error) throw targets.error;
  if (sides.error) throw sides.error;
  if (reactions.error) throw reactions.error;
  return {
    dishes,
    usual,
    home,
    targets: targets.data.map((row) => ({
      eaterId: row.eater_id,
      from: row.effective_from,
      kcalMin: row.kcal_min,
      kcalTarget: row.kcal_target,
      kcalMax: row.kcal_max,
      proteinG: row.protein_g,
    })),
    // A side without nutrition cannot fill a gap: nobody knows how much of it would.
    sides: sides.data.flatMap((food) =>
      food.booster_g !== null &&
      food.kcal !== null &&
      food.protein_g !== null &&
      food.carbs_g !== null &&
      food.fat_g !== null
        ? [
            {
              productId: food.id,
              name: food.name,
              servingG: food.booster_g,
              isSupplement: food.is_supplement,
              per100g: {
                kcal: food.kcal,
                proteinG: food.protein_g,
                carbsG: food.carbs_g,
                fatG: food.fat_g,
              },
            },
          ]
        : [],
    ),
    sideGroups: Object.fromEntries(
      sides.data.map((food) => [food.id, food.food_group]),
    ),
    reactions: reactions.data.map((row) => ({
      eaterId: row.eater_id,
      reaction: row.reaction === "like" ? "like" : "dislike",
      from: row.from_date,
      until: row.until_date,
      recipeId: row.recipe_id ?? undefined,
      productId: row.product_id ?? undefined,
      foodGroup: row.food_group ? FoodGroup.parse(row.food_group) : undefined,
    })),
  };
}

/** What day_slots() really answers: the generated types say that its numbers are never null. */
type DaySlotRow = {
  eater_id: string;
  date: IsoDate;
  slot: string;
  state: string;
  kcal: number | null;
  protein_g: number | null;
  planned_kcal: number | null;
  planned_protein_g: number | null;
  missing_count: number;
};
/** Per person and meal: recorded, else planned or a guess, else unknown. */
export async function loadDaySlots(
  supabase: Client,
  from: IsoDate,
  to: IsoDate,
): Promise<DaySlot[]> {
  const { data, error } = await supabase.rpc("day_slots", {
    p_from: from,
    p_to: to,
  });
  if (error) throw error;
  return data.map((row: DaySlotRow) => ({
    eaterId: row.eater_id,
    date: row.date,
    slot: Slot.parse(row.slot),
    state: row.state,
    kcal: row.kcal,
    proteinG: row.protein_g,
    plannedKcal: row.planned_kcal,
    plannedProteinG: row.planned_protein_g,
    missingCount: row.missing_count,
  }));
}
