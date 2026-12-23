// How two names are compared, and how a name is remembered. Pure and small: the phone uses it too.

import { cut } from "../../domain/clean-text.ts";

/** Words that say how a food looks or is cut, not what it is. "ground", "whole" or "low" do change the food, so they stay. */
const EMPTY_WORDS = new Set([
  "a",
  "an",
  "of",
  "the",
  "and",
  "or",
  "fresh",
  "freshly",
  "large",
  "medium",
  "small",
  "big",
  "ripe",
  "raw",
  "boneless",
  "skinless",
  "organic",
  "chopped",
  "diced",
  "sliced",
  "minced",
  "grated",
  "shredded",
  "peeled",
]);
const singular = (word: string) =>
  word.length <= 3 || /(?:ss|us|is)$/.test(word)
    ? word
    : word
        .replace(/ies$/, "y")
        .replace(/(o|sh|ch|x)es$/, "$1")
        .replace(/s$/, "");

export const nameWords = (name: string): string[] =>
  name
    .toLowerCase()
    .replace(/ł/g, "l")
    .normalize("NFD")
    .replace(/\p{M}|['’]/gu, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter((word) => word !== "" && !EMPTY_WORDS.has(word))
    .map(singular);

/** Same key, same food name: word order, plural and cutting words do not matter. */
export const nameKey = (name: string) => nameWords(name).sort().join(" ");

/** Names that led to a food before are kept in lower case. */
export const aliasKey = (name: string) =>
  cut(name.trim().toLowerCase(), 120).trim();

/** What a scan calls an item: brand and name, because two brands are two foods. */
export const scannedName = (item: { name: string; brand: string | null }) =>
  item.brand ? `${item.brand} ${item.name}` : item.name;
