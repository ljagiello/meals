import type { Route } from "next";
import Link from "next/link";
import { isEveryoneOut, type Meal } from "./meal";

/** The way from a meal to its recipe, directly below the title of a sheet. */
export function SeeRecipe({
  meal,
  onFollow,
}: {
  meal: Meal | null;
  /** Closes the sheet: the page below it stays alive in the background. */
  onFollow: () => void;
}) {
  const recipeId = meal && !isEveryoneOut(meal) ? meal.plan.recipeId : null;
  return (
    <div className="pl-axis">
      {meal && recipeId ? (
        <Link
          className="link"
          href={`/recipes/${recipeId}?meal=${meal.plan.id}` as Route}
          onClick={onFollow}
        >
          See the recipe
        </Link>
      ) : (
        // Its room is kept free, so that the first dish moves nothing.
        <div className="min-h-11" />
      )}
    </div>
  );
}
