import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { Location, Measure } from "../../domain/drafts.ts";
import type { Database } from "../../lib/supabase/database.types.ts";
import type { FoodIndex } from "./match-food.ts";

const Measures = z.array(Measure);

/** Everything the matching needs, read once per job. */
export async function loadFoods(
  db: SupabaseClient<Database>,
): Promise<FoodIndex> {
  const [products, aliases] = await Promise.all([
    db
      .from("products")
      .select(
        "id, name, brand, barcode, density_g_per_ml, protein_g, is_staple, location, archived_at, product_measures (unit, grams, source)",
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
        measures: Measures.parse(row.product_measures),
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
