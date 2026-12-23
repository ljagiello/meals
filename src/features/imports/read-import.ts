// The work behind one import: from photos, a page, text or a wish to the draft that people review. No writes here.
import type { ProductDraft, RecipeDraft } from "../../domain/drafts.ts";
import { toGrams } from "../../domain/normalize.ts";
import type { Database } from "../../lib/supabase/database.types.ts";
import type { AiOptions, Photo, TaskId } from "./ai/ai-task.ts";
import { saneWeight } from "./ai/check-lines.ts";
import {
  generateRecipe,
  type MatchedLine,
  type Wish,
} from "./ai/generate-recipe.ts";
import { pageRecipe, pageText } from "./ai/page-recipe.ts";
import { type ImportDraft, readPhotos } from "./ai/read-photos.ts";
import { readLines } from "./ai/recipe-lines.ts";
import { recipeJsonLd } from "./ai/recipe-url.ts";
import { scanStock } from "./ai/scan-stock.ts";
import { type FoodIndex, findKnown, findSimilar } from "./match-food.ts";
import type { ImportErrorCode } from "./messages.ts";
import { foodToMake, reviewDraft, reviewPage } from "./recipe-review.ts";
import { stockItems } from "./stock-items.ts";
import type { LabelReview, StoredDraft } from "./stored-draft.ts";
import type { World } from "./world.ts";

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
/** What an import needs from our own database. */
export type Home = {
  foods: () => Promise<FoodIndex>;
  /** null = one of them is gone. */
  photos: (ids: string[]) => Promise<Photo[] | null>;
  wish: (row: ImportRow) => Promise<Wish>;
};
type Used = { modelId: string; inputTokens: number; outputTokens: number };
export type Reading =
  | { ok: true; draft: StoredDraft; used: Used | null }
  | { ok: false; code: ImportErrorCode };

const failed = (code: ImportErrorCode): Reading => ({ ok: false, code });

/** Less text than this is a cookie notice or an app that needs JavaScript, not a recipe. */
const SHORTEST_PAGE = 200;

export async function readImport(
  row: ImportRow,
  home: Home,
  world: World,
  deadline: number,
): Promise<Reading> {
  const options = (task: TaskId): AiOptions => ({
    ai: world.ai(task),
    deadline,
  });
  if (row.kind === "stock") {
    const photos = await home.photos(row.photo_ids);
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
        items: await stockItems(seen.value, await home.foods(), world.lookUp),
        unusablePhotos,
      },
    };
  }
  if (row.kind === "product") {
    const photos = await home.photos(row.photo_ids);
    if (!photos) return failed("unreadable");
    const read = await readPhotos(
      "read-label",
      { photos, text: null },
      options("read-label"),
    );
    if (!read.ok) return read;
    const { products } = read.value;
    if (products.length === 0) return failed(nothingFound(read.value));
    const foods = await home.foods();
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
    const [wish, foods] = await Promise.all([home.wish(row), home.foods()]);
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
          reviewDraft(written.draft, foods, {
            from: "ai",
            written: row.high_protein ? written : null,
          }),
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
        home.foods(),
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
  const photos = await home.photos(row.photo_ids);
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
  const foods = await home.foods();
  return {
    ok: true,
    used: read,
    draft: {
      type: "recipe",
      recipes: recipes.map(({ recipe }) =>
        reviewDraft(
          recipe,
          foods,
          text === null ? { from: "photo" } : { from: "text", text },
        ),
      ),
    },
  };
}

const nothingFound = ({ photos }: ImportDraft): ImportErrorCode =>
  photos.length > 0 && photos.every((photo) => photo.kind === "unreadable")
    ? "unreadable"
    : "bad_output";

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
          : toGrams(
              line.quantity,
              line.unit,
              food,
              saneWeight(line.unit, line.gramsPerUnitEstimate),
            );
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
