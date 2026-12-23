// @vitest-environment node
import { expect, test } from "vitest";
import { z } from "zod";
import { RecipeDraft, StockDraft } from "@/domain/drafts";
import { EatenOutDraft } from "./estimate-meal";
import { ImportDraft } from "./read-photos";
import { LinesDraft } from "./recipe-lines";

type J = null | boolean | number | string | J[] | { [k: string]: J };
/** Limits of strict output schemas: https://platform.claude.com/docs/en/build-with-claude/structured-outputs/schema-rules */
function measure(schema: z.ZodType) {
  const json = JSON.parse(JSON.stringify(z.toJSONSchema(schema))) as J;
  const size = { nullable: 0, optional: 0, depth: 0 };
  const keywords = new Set<string>();
  const walk = (node: J, depth: number, isNames = false): void => {
    if (Array.isArray(node)) {
      for (const n of node) walk(n, depth);
      return;
    }
    if (node === null || typeof node !== "object") return;
    const here = node.type === "object" && !isNames ? depth + 1 : depth;
    size.depth = Math.max(size.depth, here);
    if (!isNames) {
      for (const key of Object.keys(node)) keywords.add(key);
      if (Array.isArray(node.anyOf) || Array.isArray(node.type))
        size.nullable++;
      const names = node.properties;
      const required = Array.isArray(node.required) ? node.required : [];
      if (names && typeof names === "object" && !Array.isArray(names))
        size.optional += Object.keys(names).filter(
          (key) => !required.includes(key),
        ).length;
    }
    for (const [key, value] of Object.entries(node))
      walk(value, here, !isNames && key === "properties");
  };
  walk(json, 0);
  return { ...size, keywords };
}

test.each(
  Object.entries({
    ImportDraft,
    StockDraft,
    RecipeDraft,
    LinesDraft,
    EatenOutDraft,
  }),
)("%s fits one strict request", (_name, schema) => {
  const { nullable, optional, depth, keywords } = measure(schema);
  expect(nullable).toBeLessThanOrEqual(16);
  expect(optional).toBe(0);
  expect(depth).toBeLessThanOrEqual(10);
  for (const refused of [
    "minimum",
    "maximum",
    "minLength",
    "maxLength",
    "minItems",
    "maxItems",
    "pattern",
    "format",
  ])
    expect(keywords).not.toContain(refused);
});
