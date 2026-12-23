// What an import reads from our own database.
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { Location, Measure } from "../../domain/drafts.ts";
import { todayIn } from "../../lib/dates.ts";
import type { Database } from "../../lib/supabase/database.types.ts";
import type { Photo } from "./ai/ai-task.ts";
import { HIGH_PROTEIN_G, type Wish } from "./ai/generate-recipe.ts";
import type { FoodIndex } from "./match-food.ts";
import type { Home, ImportRow } from "./read-import.ts";

type Db = SupabaseClient<Database>;
const Measures = z.array(Measure);

/** The weight of a whole onion as it is bought also says how much "1 onion" is in a recipe. */
const withPiece = (measures: Measure[], grams: number | null): Measure[] =>
  grams && !measures.some(({ unit }) => unit === "piece")
    ? [
        ...measures,
        { unit: "piece", grams: Math.round(grams), source: "estimate" },
      ]
    : measures;

/** Everything the matching needs. */
async function loadFoods(db: Db): Promise<FoodIndex> {
  const [products, aliases] = await Promise.all([
    db
      .from("products")
      .select(
        "id, name, brand, barcode, density_g_per_ml, protein_g, piece_g, usable_fraction, is_staple, location, archived_at, product_measures (unit, grams, source)",
      )
      .order("name"),
    db.from("product_aliases").select("alias, product_id"),
  ]);
  if (products.error) throw products.error;
  if (aliases.error) throw aliases.error;
  return {
    foods: products.data
      .filter((row) => row.archived_at === null)
      .map((row) => ({
        id: row.id,
        name: row.name,
        brand: row.brand,
        barcode: row.barcode,
        measures: withPiece(
          Measures.parse(row.product_measures),
          row.piece_g && row.piece_g * row.usable_fraction,
        ),
        densityGPerMl: row.density_g_per_ml,
        proteinPer100g: row.protein_g,
        isStaple: row.is_staple,
        location: Location.parse(row.location),
      })),
    aliases: new Map(
      aliases.data.map((row) => [row.alias, row.product_id] as const),
    ),
    usedBarcodes: new Set(
      products.data.flatMap((row) =>
        row.archived_at !== null && row.barcode !== null ? [row.barcode] : [],
      ),
    ),
  };
}

/** null = one of them is gone. */
async function loadPhotos(ids: string[], db: Db): Promise<Photo[] | null> {
  const files = await Promise.all(
    ids.map((id) => db.storage.from("imports").download(`${id}/full.jpg`)),
  );
  const photos: Photo[] = [];
  for (const { data } of files) {
    if (!data) return null;
    photos.push({
      bytes: new Uint8Array(await data.arrayBuffer()),
      mediaType: "image/jpeg",
    });
  }
  return photos;
}

/** Only what the recipe needs: how many eat, what to leave out now, and what is at home. No names, ages or targets. */
async function readWish(row: ImportRow, db: Db): Promise<Wish> {
  const { data: household } = await db
    .from("households")
    .select("timezone")
    .single();
  const today = todayIn(household?.timezone ?? "America/Los_Angeles");
  const [eaters, dislikes, stock] = await Promise.all([
    db.from("eaters").select("id").eq("is_active", true),
    db
      .from("reactions")
      .select("food_group, products (name), recipes (title)")
      .eq("reaction", "dislike")
      .lte("from_date", today)
      .gte("until_date", today),
    db
      .from("stock_items")
      .select("products (name)")
      .or("amount.is.null,amount.gt.0")
      .order("last_seen_at", { ascending: false })
      .limit(40),
  ]);
  for (const { error } of [eaters, dislikes, stock]) if (error) throw error;
  return {
    text: row.source_text ?? "",
    servings: Math.max(1, eaters.data?.length ?? 0),
    highProteinG: row.high_protein ? HIGH_PROTEIN_G : null,
    avoid: [
      ...new Set(
        (dislikes.data ?? []).flatMap(
          (one) =>
            one.products?.name ??
            one.recipes?.title ??
            one.food_group?.replace("_", " ") ??
            [],
        ),
      ),
    ],
    atHome: [...new Set((stock.data ?? []).map((one) => one.products.name))],
  };
}

export const homeFrom = (db: Db): Home => ({
  foods: () => loadFoods(db),
  photos: (ids) => loadPhotos(ids, db),
  wish: (row) => readWish(row, db),
});
