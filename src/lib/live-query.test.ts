import { expect, test } from "vitest";
import { isFinal } from "./live-query";
import { NotWritten } from "./outcome";

const withCode = (code: string | number) =>
  Object.assign(new Error("x"), { code });

test("only an answer from Postgres is final; a lost or slow connection is tried again", () => {
  expect(isFinal(new NotWritten("already_eaten"))).toBe(true);
  for (const code of ["P0001", "P0002", "22P02", "23505", "42501"])
    expect(isFinal(withCode(code)), code).toBe(true);
  const timedOut = new DOMException("The operation timed out", "TimeoutError");
  expect(timedOut.code).toBe(23);
  expect(isFinal(timedOut)).toBe(false);
  expect(isFinal(new TypeError("Failed to fetch"))).toBe(false);
  expect(isFinal(withCode(""))).toBe(false);
  expect(isFinal(withCode("57014"))).toBe(false); // canceled by the server
});
