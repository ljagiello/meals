"use client";

import { useState } from "react";

/** Several recipes or labels in one photo: reviewed one after another, saved together. */
export function useOneByOne<Item, Result>(
  items: Item[],
  save: (results: Result[]) => void,
) {
  const [at, setAt] = useState(0);
  const [results, setResults] = useState<Result[]>([]);
  const isLast = at === items.length - 1;
  const next = (all: Result[]) => {
    if (isLast) return save(all);
    setResults(all);
    setAt(at + 1);
    window.scrollTo(0, 0);
  };
  return {
    item: items[at],
    isLast,
    /** "1 of 2", or null when there is only one. */
    place: items.length > 1 ? `${at + 1} of ${items.length}` : null,
    done: (result: Result) => next([...results, result]),
    /** Missing when nothing would be left to save. */
    skip:
      items.length > 1 && (!isLast || results.length > 0)
        ? () => next(results)
        : undefined,
  };
}
