import { expect, test } from "vitest";
import {
  EMPTY,
  named,
  type Person,
  renamed,
  sameName,
  setupArgument,
} from "./people";

const person = (name: string, more: Partial<Person> = {}): Person => ({
  ...EMPTY,
  name,
  ...more,
});

test("there is always one blank line for one more person", () => {
  let people = [EMPTY, EMPTY];
  people = renamed(people, 0, "Adult 1");
  expect(people).toHaveLength(2);
  people = renamed(people, 1, "Adult 2");
  expect(people.map((p) => p.name)).toEqual(["Adult 1", "Adult 2", ""]);
  people = renamed(people, 0, "");
  expect(named(people).map((p) => p.name)).toEqual(["Adult 2"]);
});

test("two people with one name are noticed, blank lines are not", () => {
  expect(sameName([person("Adult"), person(" adult ")])).toBe(true);
  expect(sameName([person("Adult"), EMPTY, EMPTY])).toBe(false);
});

test("adults get the starting values, somebody who is growing gets none", () => {
  const me = person(" Adult 1 ", { growing: true }); // a leftover tick from before "me" was chosen
  const teen = person("Teen", {
    growing: true,
    usual: { away: [{ weekday: 1, slot: "lunch" }], size: "big" },
  });
  expect(setupArgument([me, EMPTY, person("Adult 2"), teen], me)).toMatchObject(
    [
      {
        name: "Adult 1",
        is_me: true,
        target_mode: "range",
        target: { kcal_target: 2000, protein_g: 100 },
      },
      { name: "Adult 2", is_me: false, target_mode: "range" },
      {
        name: "Teen",
        is_me: false,
        target_mode: "floor",
        target: null,
        usually_away: [{ weekday: 1, slot: "lunch", size: "big" }],
      },
    ],
  );
});
