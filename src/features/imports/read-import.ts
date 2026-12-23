// The work behind one import: from photos, a page, text or a wish to the draft that people review. No writes here.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ProductDraft, RecipeDraft } from "../../domain/drafts.ts";
import { toGrams } from "../../domain/normalize.ts";
import { todayIn } from "../../lib/dates.ts";
import type { Database } from "../../lib/supabase/database.types.ts";
import type { AiOptions, Photo, TaskId } from "./ai/ai-task.ts";
import {
  generateRecipe,
  HIGH_PROTEIN_G,
  type MatchedLine,
  type Wish,
} from "./ai/generate-recipe.ts";
import { pageRecipe, pageText } from "./ai/page-recipe.ts";
import { type ImportDraft, readPhotos } from "./ai/read-photos.ts";
import { readLines } from "./ai/recipe-lines.ts";
import { recipeJsonLd } from "./ai/recipe-url.ts";
import { scanStock } from "./ai/scan-stock.ts";
import { loadFoods } from "./load-foods.ts";
import { type FoodIndex, findKnown, findSimilar } from "./match-food.ts";
import type { ImportErrorCode } from "./messages.ts";
import { foodToMake, reviewDraft, reviewPage } from "./recipe-review.ts";
import { stockItems } from "./stock-items.ts";
import type { LabelReview, StoredDraft } from "./stored-draft.ts";
import type { World } from "./world.ts";

type Db = SupabaseClient<Database>;
export type ImportRow = Pick<
  Database["public"]["Tables"]["imports"]["Row"],
  | "id"
  | "kind"
  | "source_type"
  | "source_url"
  | "source_text"
  | "photo_ids"
  | "product_id"
  | "high_protein"
>;
type Used = { modelId: string; inputTokens: number; outputTokens: number };
export type Reading =
  | { ok: true; draft: StoredDraft; used: Used | null }
  | { ok: false; code: ImportErrorCode };

const failed = (code: ImportErrorCode): Reading => ({ ok: false, code });

/** Less text than this is a cookie notice or an app that needs JavaScript, not a recipe. */
const SHORTEST_PAGE = 200;

export async function readImport(
  row: ImportRow,
  db: Db,
  world: World,
  deadline: number,
): Promise<Reading> {
  const options = (task: TaskId): AiOptions => ({
    ai: world.ai(task),
    deadline,
  });
  if (row.kind === "stock") {
    const photos = await loadPhotos(row.photo_ids, db);
    if (!photos) return failed("unreadable");
    const seen = await scanStock(photos, options("stock-scan"));
    if (!seen.ok) return seen;
    const { items, unusablePhotos } = seen.value;
    if (items.length === 0) return failed("unreadable");
    return {
      ok: true,
      used: seen,
      draft: {
        type: "stock",
        items: await stockItems(seen.value, await loadFoods(db), world.lookUp),
        unusablePhotos,
      },
    };
  }
  if (row.kind === "product") {
    const photos = await loadPhotos(row.photo_ids, db);
    if (!photos) return failed("unreadable");
    const read = await readPhotos(
      "read-label",
      { photos, text: null },
      options("read-label"),
    );
    if (!read.ok) return read;
    const { products } = read.value;
    if (products.length === 0) return failed(nothingFound(read.value));
    const foods = await loadFoods(db);
    return {
      ok: true,
      used: read,
      draft: {
        type: "product",
        // A photo for one certain food shows only that food.
        labels: (row.product_id ? products.slice(0, 1) : products).map(
          ({ product, photoNumbers }) =>
            labelReview(product, photoNumbers, row.product_id, foods),
        ),
      },
    };
  }
  if (row.source_type === "ai") {
    const [wish, foods] = await Promise.all([readWish(row, db), loadFoods(db)]);
    const written = await generateRecipe(
      wish,
      async (draft) => proteinLines(draft, foods),
      options("recipe-generate"),
    );
    if (!written.ok) return written;
    return {
      ok: true,
      used: written,
      draft: {
        type: "recipe",
        recipes: [
          reviewDraft(written.draft, foods, row.high_protein ? written : null),
        ],
      },
    };
  }

  // A recipe from a link, from text or from photos.
  let text = row.source_text;
  if (row.source_url && text === null && row.photo_ids.length === 0) {
    const page = await world.loadPage(row.source_url);
    if (!page.ok) return page;
    const data = recipeJsonLd(page.html);
    const recipe = data && pageRecipe(data);
    if (recipe) {
      const [sorted, foods] = await Promise.all([
        readLines(recipe, options("recipe-lines")),
        loadFoods(db),
      ]);
      // Everything but the sorting is there already, so a missing or tired AI does not stop the import.
      return {
        ok: true,
        used: sorted.ok ? sorted : null,
        draft: {
          type: "recipe",
          recipes: [reviewPage(recipe, sorted.ok ? sorted.value : null, foods)],
        },
      };
    }
    text = pageText(page.html);
    if (text.length < SHORTEST_PAGE) return failed("blocked");
  }
  const photos = await loadPhotos(row.photo_ids, db);
  if (!photos) return failed("unreadable");
  const read = await readPhotos(
    "read-recipe",
    { photos, text },
    options("read-recipe"),
  );
  if (!read.ok) return read;
  const recipes = read.value.recipes.filter(({ recipe }) =>
    recipe.components.some((part) => part.ingredients.length > 0),
  );
  if (recipes.length === 0) return failed(nothingFound(read.value));
  const foods = await loadFoods(db);
  return {
    ok: true,
    used: read,
    draft: {
      type: "recipe",
      recipes: recipes.map(({ recipe }) => reviewDraft(recipe, foods)),
    },
  };
}

const nothingFound = ({ photos }: ImportDraft): ImportErrorCode =>
  photos.length > 0 && photos.every((photo) => photo.kind === "unreadable")
    ? "unreadable"
    : "bad_output";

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

export function labelReview(
  product: ProductDraft,
  photoNumbers: number[],
  productId: string | null,
  foods: FoodIndex,
): LabelReview {
  const food = productId
    ? foods.foods.find(({ id }) => id === productId)
    : findKnown(product, foods)?.food;
  return {
    product,
    photoNumbers,
    existing: food ? { id: food.id, name: food.name } : null,
    similar: food
      ? []
      : findSimilar(product, foods).map(({ id, name }) => ({ id, name })),
    newId: crypto.randomUUID(),
  };
}

/** Grams and protein of every line, in the order of the draft. For "High protein" only. */
export function proteinLines(
  draft: RecipeDraft,
  foods: FoodIndex,
): MatchedLine[] {
  return draft.components
    .flatMap((part) => part.ingredients)
    .map((line, i) => {
      const known = findKnown({ name: line.name }, foods)?.food;
      const food = known ?? foodToMake(line.name, line.aisle);
      const grams =
        line.quantity === null
          ? null
          : toGrams(line.quantity, line.unit, food, line.gramsPerUnitEstimate);
      return {
        line: i,
        name: line.name,
        grams: grams?.grams ?? 0,
        proteinPer100g:
          "per100g" in food
            ? (food.per100g?.proteinG ?? null)
            : food.proteinPer100g,
      };
    });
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
