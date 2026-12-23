// @vitest-environment node
import { expect, test } from "vitest";
import { newFood } from "@/features/imports/food-facts";
import { cleanJson, cleanText, cut } from "./clean-text";
import { productJson } from "./rpc";

const HALF = "\ud83c";

test("what Postgres does not take goes, everything else stays", () => {
  expect(cleanText("on\0ion")).toBe("onion");
  expect(cleanText(`Soup ${HALF}`)).toBe("Soup \ufffd");
  for (const text of ["Żurek 🍲", "2 łyżki\n1½ cup", "👨‍👩‍👦 e\u0301"])
    expect(cleanText(text)).toBe(text);
  expect(
    cleanJson('{"a":["x\\u0000",{"b":"\\ud83c"}],"n":1,"z":null}'),
  ).toEqual({ a: ["x", { b: "\ufffd" }], n: 1, z: null });
});

test("a text is cut between two letters", () => {
  expect(cut("short", 10)).toBe("short");
  expect(cut("abcdef", 3)).toBe("abc");
  expect(cut(`${"a".repeat(39)}🍲`, 40)).toBe("a".repeat(39));
  expect(cut(`${"a".repeat(38)}🍲`, 40)).toBe(`${"a".repeat(38)}🍲`);
  // One letter for people, made of several for the computer.
  expect(cut("Dinner 👨‍👩‍👦", 10)).toBe("Dinner ");
  expect(cut("cafe\u0301", 4)).toBe("caf");
});

test("everything that is written goes through it", () => {
  const food = newFood({ id: crypto.randomUUID(), name: "Soup" });
  expect(
    JSON.stringify(
      productJson({ ...food, name: `So\0up ${HALF}`, brand: `x${HALF}` }),
    ),
  ).toMatch(/"name":"Soup \ufffd".*"brand":"x\ufffd"/);
});
