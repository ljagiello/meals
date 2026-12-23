import { Change, Shopping } from "@/domain/shopping";

/**
 * What the phone keeps for a shop without signal: the list as it was last seen, and every change that is not sent yet.
 * One key per change, so that two open tabs cannot overwrite each other. Kept per account.
 */
const listKey = (me: string) => `shopping:${me}:list`;
const changesKey = (me: string) => `shopping:${me}:change:`;

/** Storage can be full or switched off. The list then works as before, only without surviving a reload. */
function quietly<T>(what: () => T): T | undefined {
  try {
    return what();
  } catch {
    return undefined;
  }
}

export const keepList = (me: string, shopping: Shopping) =>
  quietly(() =>
    localStorage.setItem(
      listKey(me),
      JSON.stringify({ shopping, at: Date.now() }),
    ),
  );
export function keptList(me: string) {
  const kept = quietly(() =>
    JSON.parse(localStorage.getItem(listKey(me)) ?? "null"),
  );
  const { data } = Shopping.safeParse(kept?.shopping);
  return data ? { shopping: data, at: Number(kept.at) || 0 } : undefined;
}

export const keepChange = (me: string, change: Change) =>
  quietly(() =>
    localStorage.setItem(changesKey(me) + change.id, JSON.stringify(change)),
  );
export const forgetChange = (me: string, change: Change) =>
  quietly(() => localStorage.removeItem(changesKey(me) + change.id));
/** In the order of the taps. */
export function keptChanges(me: string): Change[] {
  const keys = quietly(() =>
    Object.keys(localStorage).filter((key) => key.startsWith(changesKey(me))),
  );
  return (keys ?? [])
    .flatMap((key) => {
      const { data } = Change.safeParse(
        quietly(() => JSON.parse(localStorage.getItem(key) ?? "null")),
      );
      return data ? [data] : [];
    })
    .toSorted((a, b) => a.at.localeCompare(b.at));
}
