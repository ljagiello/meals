import { expect, test } from "vitest";
import { zoneChoices, zoneName } from "./time-zones";

test("a zone has the name people use", () => {
  expect(zoneName("America/Los_Angeles")).toBe("Pacific Time");
});

test("the zone in use and the phone's are always there, each name once", () => {
  const names = zoneChoices("America/Los_Angeles", "Europe/Paris").map(
    ({ name }) => name,
  );
  expect(names).toContain("Pacific Time");
  expect(names).toContain("Central European Time");
  expect(new Set(names).size).toBe(names.length);
  // Another zone with the same name does not replace the one in use.
  expect(zoneChoices("US/Pacific", "America/Los_Angeles")).toContainEqual({
    zone: "US/Pacific",
    name: "Pacific Time",
  });
});
