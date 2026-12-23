"use client";

import { useSyncExternalStore } from "react";
import type { RecipeForm } from "./recipe-form";

/** Changes that are not saved yet. */
export type Draft = RecipeForm & {
  /** Only for a saved recipe that is changed. It stays the same until the changes are saved or dropped. */
  edit?: {
    /** The version these changes were started from; null = a new recipe. */
    seenVersion: string | null;
    /** What the recipe's version will be. A save that is sent twice is known by it. */
    version: string;
  };
};

/** They outlive the page, so a wrong tap on Back loses nothing. */
const drafts = new Map<string, Draft>();
const listeners = new Set<() => void>();

export function setDraft(id: string, form: Draft | null) {
  if (form) drafts.set(id, form);
  else drafts.delete(id);
  for (const tell of listeners) tell();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
/** null = nothing was changed. */
export const useDraft = (id: string): Draft | null =>
  useSyncExternalStore(
    subscribe,
    () => drafts.get(id) ?? null,
    () => null,
  );

/** The place for a second draft of the same recipe, while the other one is looked at. */
export const asideOf = (id: string) => `${id}/aside`;

/** Somebody else has saved the recipe since these changes were started. */
export const isOutdated = (
  draft: Draft | null,
  saved: { version: string } | null | undefined,
): boolean =>
  !!draft?.edit &&
  !!saved &&
  saved.version !== draft.edit.seenVersion &&
  saved.version !== draft.edit.version;
