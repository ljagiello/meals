"use client";

import type { ReactNode } from "react";
import type { RecipeForm } from "./recipe-form";

/**
 * The finished recipe, where a tap on a line changes it. It saves nothing: the page around it has the way back and the Save
 * button, and turns the form into the arguments of a save with toRecipe().
 */
export function RecipeEditor(_props: {
  value: RecipeForm;
  onChange: (next: RecipeForm) => void;
  /** Replaces the line under the title, such as "From a link, not saved yet". */
  note?: ReactNode;
}) {
  return null;
}
