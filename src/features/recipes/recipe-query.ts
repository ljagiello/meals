import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import {
  Aisle,
  ComponentRole,
  MeasureUnit,
  PrintedNutrient,
  RecipeIngredientInput,
  RecipeInput,
  RecipeStep,
  Slot,
  Unit,
} from "@/domain/drafts";
import { createClient } from "@/lib/supabase/client";
import { amountQuestion, type FormFood, type RecipeForm } from "./recipe-form";

export type SavedRecipe = RecipeForm & {
  archivedAt: string | null;
  /** Another one after every save of the recipe, and after nothing else. */
  version: string;
};

const FOOD =
  "id, name, density_g_per_ml, product_measures (unit, grams, source)";
const MeasureSource = z.enum(["label", "reference", "measured", "estimate"]);

/** A row of products as FOOD reads it. */
const formFood = (row: {
  id: string;
  name: string;
  density_g_per_ml: number | null;
  product_measures: { unit: string; grams: number; source: string }[];
}): FormFood => ({
  id: row.id,
  name: row.name,
  densityGPerMl: row.density_g_per_ml,
  measures: row.product_measures.map(({ unit, grams, source }) => ({
    unit: MeasureUnit.parse(unit),
    grams,
    source: MeasureSource.parse(source),
  })),
  isNew: false,
});

/** The whole recipe, in the shape the editor changes. null = there is none with this id. */
async function fetchRecipe(id: string): Promise<SavedRecipe | null> {
  const { data, error } = await createClient()
    .from("recipes")
    .select(
      `id, title, short_title, servings, total_minutes, slots, tags, steps, source_type, source_url, source_site,
       stated_nutrition, photo_id, import_id, archived_at, version,
       recipe_components (id, position, name, role, cooked_weight_g,
         recipe_ingredients (position, grams, quantity, unit, grams_source, preparation, optional, amount_open, products (aisle, ${FOOD})))`,
    )
    .eq("id", id)
    .order("position", { referencedTable: "recipe_components" })
    .order("position", {
      referencedTable: "recipe_components.recipe_ingredients",
    })
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const { gramsSource } = RecipeIngredientInput.shape;
  return {
    id: data.id,
    title: data.title,
    shortTitle: data.short_title,
    servings: data.servings,
    totalMinutes: data.total_minutes,
    slots: z.array(Slot).parse(data.slots),
    tags: data.tags,
    steps: z
      .array(RecipeStep)
      .parse(data.steps)
      .map((step, i) => ({ ...step, key: `${data.id}/${i}` })),
    sourceType: RecipeInput.shape.sourceType.parse(data.source_type),
    sourceUrl: data.source_url,
    sourceSite: data.source_site,
    statedPerServing: z
      .array(PrintedNutrient)
      .catch([])
      .parse(data.stated_nutrition ?? []),
    photoId: data.photo_id,
    importId: data.import_id,
    archivedAt: data.archived_at,
    version: data.version,
    components: data.recipe_components.map((part) => ({
      id: part.id,
      name: part.name,
      role: ComponentRole.parse(part.role),
      cookedWeightG: part.cooked_weight_g,
      ingredients: part.recipe_ingredients.map((line) => {
        const food = formFood(line.products);
        return {
          key: `${part.id}/${line.position}`,
          food,
          grams: line.grams,
          quantity: line.quantity,
          unit: Unit.parse(line.unit),
          gramsSource: gramsSource.parse(line.grams_source),
          gramsPerUnit:
            line.grams_source === "estimate" && line.grams && line.quantity
              ? line.grams / line.quantity
              : null,
          preparation: line.preparation,
          optional: line.optional,
          question: line.amount_open
            ? amountQuestion({
                measures: food.measures,
                aisle: Aisle.parse(line.products.aisle),
              })
            : null,
        };
      }),
    })),
  };
}

export const recipeQuery = (id: string) =>
  queryOptions({
    queryKey: ["recipes", "one", id],
    queryFn: () => fetchRecipe(id),
  });

/** Every saved food, for picking one while typing. */
export const foodsQuery = queryOptions({
  queryKey: ["kitchen", "names"],
  queryFn: async (): Promise<FormFood[]> => {
    const { data, error } = await createClient()
      .from("products")
      .select(FOOD)
      .is("archived_at", null)
      .order("name");
    if (error) throw error;
    return data.map(formFood);
  },
});
