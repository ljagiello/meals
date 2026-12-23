"use client";

import { useSyncExternalStore } from "react";
import type { RecipeForm } from "./recipe-form";

/** Changes that are not saved yet. They outlive the page, so a wrong tap on Back loses nothing. */
const drafts = new Map<string, RecipeForm>();
const listeners = new Set<() => void>();

export function setDraft(id: string, form: RecipeForm | null) {
  if (form) drafts.set(id, form);
  else drafts.delete(id);
  for (const tell of listeners) tell();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
/** null = nothing was changed. */
export const useDraft = (id: string): RecipeForm | null =>
  useSyncExternalStore(
    subscribe,
    () => drafts.get(id) ?? null,
    () => null,
  );
