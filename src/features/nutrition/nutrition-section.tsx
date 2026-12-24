"use client";

import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import type { PrintedNutrient } from "@/domain/drafts";
import { totalCarbs } from "@/domain/portioning";
import { createClient } from "@/lib/supabase/client";
import { ClosedSection } from "@/ui/closed-section";
import { Row } from "@/ui/row";
import { calories, exactCalories, exactGrams, grams } from "./format";
import { LabelPhoto } from "./label-photo";
import { SMALL_G } from "./summary";
import { TypeNumbers } from "./type-numbers";

const Small = ({ children }: { children: ReactNode }) => (
  <p className="small pl-axis">{children}</p>
);

/** "The website says 540 kcal, 30 g protein". Only for comparison: nothing is ever calculated with it. */
function statedText(stated: PrintedNutrient[]): string {
  const names: Partial<Record<PrintedNutrient["nutrient"], string>> = {
    protein: " protein",
    carbs: " carbs",
    fat: " fat",
    fiber: " fiber",
  };
  return stated
    .flatMap(({ nutrient, amount, unit }) => {
      if (amount === null) return [];
      if (nutrient === "energy")
        return unit === "kcal" ? [`${exactCalories(amount)} kcal`] : [];
      const name = names[nutrient];
      return name ? [`${amount} ${unit}${name}`] : [];
    })
    .join(", ");
}

/** The closed "Nutrition" section at the end of a recipe. Owner: nutrition. */
export function RecipeNutrition({ recipeId }: { recipeId: string }) {
  const { data } = useQuery({
    queryKey: ["nutrition", "recipe", recipeId],
    queryFn: async () => {
      const supabase = createClient();
      const [sums, recipe, missing] = await Promise.all([
        supabase
          .from("recipe_nutrition")
          .select()
          .eq("recipe_id", recipeId)
          .maybeSingle()
          .throwOnError(),
        supabase
          .from("recipes")
          .select("servings, stated_nutrition, source_site")
          .eq("id", recipeId)
          .maybeSingle()
          .throwOnError(),
        supabase
          .from("recipe_ingredients")
          .select(
            "grams, products!inner(id, name), recipe_components!inner(recipe_id)",
          )
          .eq("recipe_components.recipe_id", recipeId)
          .eq("products.nutrition_source", "missing")
          .throwOnError(),
      ]);
      // Without grams it is "to taste": next to nothing.
      const missingG = missing.data.reduce(
        (sum, row) => sum + (row.grams ?? 0),
        0,
      );
      const servings = recipe.data?.servings ?? 1;
      return {
        sums: sums.data,
        servings,
        atLeast: missingG / servings >= SMALL_G,
        site: recipe.data?.source_site ?? null,
        // Written by save_recipe() from RecipeInput, so it has this shape.
        stated: (recipe.data?.stated_nutrition ?? []) as PrintedNutrient[],
        missing: [...new Set(missing.data.map((row) => row.products.name))],
      };
    },
  });
  return (
    <ClosedSection title="Nutrition">
      {data?.sums ? (
        <RecipeNumbers {...data} sums={data.sums} />
      ) : data ? (
        <Small>No nutrition yet</Small>
      ) : null}
    </ClosedSection>
  );
}

function RecipeNumbers({
  sums,
  servings,
  atLeast,
  site,
  stated,
  missing,
}: {
  sums: {
    kcal: number | null;
    protein_g: number | null;
    total_carbs_g: number | null;
    fat_g: number | null;
    fiber_g: number | null;
    fiber_partial: boolean | null;
  };
  servings: number;
  atLeast: boolean;
  site: string | null;
  stated: PrintedNutrient[];
  missing: string[];
}) {
  const says = statedText(stated);
  return (
    <>
      {/* Not a plate of this household: those are above, under "What each of you gets". */}
      <Small>
        {servings === 1
          ? "The whole recipe"
          : `Per serving: the whole recipe divided by ${servings}`}
      </Small>
      <Row left={calories(sums.kcal ?? 0, atLeast)}>Calories</Row>
      <Row left={grams(sums.protein_g ?? 0, atLeast)}>Protein</Row>
      <Row
        left={grams(sums.total_carbs_g ?? 0, atLeast)}
        note={sums.fiber_partial ? "fiber not stated" : undefined}
      >
        Carbs
      </Row>
      <Row left={grams(sums.fat_g ?? 0, atLeast)}>Fat</Row>
      {missing.length > 0 ? (
        <Small>
          {atLeast ? "+ At least. " : ""}No nutrition yet: {missing.join(", ")}
        </Small>
      ) : null}
      <Small>Added up from the ingredients</Small>
      {says ? (
        <Small>
          {site ?? "The website"} says {says}
        </Small>
      ) : null}
    </>
  );
}

type Food = {
  nutrition_source: string;
  nutrition_ref: string | null;
  barcode: string | null;
  kcal: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  fiber_g: number | null;
};

/** Where the numbers come from, in words. The license of Open Food Facts asks for its name and a link. */
function SourceOf({ food }: { food: Food }) {
  switch (food.nutrition_source) {
    case "database": {
      const code = food.nutrition_ref?.match(/\d{8,14}/)?.[0] ?? food.barcode;
      return (
        <a
          className="link ml-axis"
          target="_blank"
          rel="noreferrer"
          href={`https://world.openfoodfacts.org/${code ? `product/${code}` : ""}`}
        >
          Data from Open Food Facts
        </a>
      );
    }
    case "generic":
      return <Small>USDA, for this kind of food in general</Small>;
    case "label":
      return <Small>From the label</Small>;
    case "manual":
      return <Small>Typed in</Small>;
    default:
      return null;
  }
}

/** The closed "Nutrition" section at the end of a food, with its source. Owner: nutrition. */
export function FoodNutrition({ productId }: { productId: string }) {
  const [typing, setTyping] = useState(false);
  const { data: food } = useQuery({
    queryKey: ["nutrition", "food", productId],
    queryFn: async () =>
      (
        await createClient()
          .from("products")
          .select(
            "nutrition_source, nutrition_ref, barcode, kcal, protein_g, carbs_g, fat_g, fiber_g",
          )
          .eq("id", productId)
          .maybeSingle()
          .throwOnError()
      ).data,
  });
  return (
    <ClosedSection title="Nutrition">
      {food ? (
        <>
          <FoodNumbers food={food} />
          <div className="flex flex-col items-start pl-axis">
            <LabelPhoto productId={productId}>Photo of the label</LabelPhoto>
            <button
              type="button"
              className="link"
              onClick={() => setTyping(true)}
            >
              Type in the numbers
            </button>
          </div>
          <TypeNumbers
            productId={productId}
            open={typing}
            onClose={() => setTyping(false)}
          />
        </>
      ) : null}
    </ClosedSection>
  );
}

function FoodNumbers({ food }: { food: Food }) {
  const { kcal, protein_g, carbs_g, fat_g, fiber_g } = food;
  if (food.nutrition_source === "negligible")
    return <Small>Too little to count</Small>;
  if (kcal === null || protein_g === null || carbs_g === null || fat_g === null)
    return <Small>No nutrition yet</Small>;
  return (
    <>
      <Small>Per 100 g</Small>
      <Row left={exactCalories(kcal)}>Calories</Row>
      <Row left={exactGrams(protein_g)}>Protein</Row>
      <Row
        left={exactGrams(totalCarbs(carbs_g, fiber_g))}
        note={fiber_g === null && carbs_g > 0 ? "fiber not stated" : undefined}
      >
        Carbs
      </Row>
      <Row left={exactGrams(fat_g)}>Fat</Row>
      <SourceOf food={food} />
    </>
  );
}
