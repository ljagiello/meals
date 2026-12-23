// What setup and the Household page write about people.
import { SetupEater } from "@/domain/plan";
import { type Json, setupJson } from "@/domain/rpc";
import { STARTING_TARGET } from "@/features/nutrition/targets";
import type { createClient } from "@/lib/supabase/client";
import { ALWAYS_HERE, type Usual, usualJson } from "./usual";

type Client = ReturnType<typeof createClient>;

/** One line of the first setup screen, and what the next screens say about it. */
export type Person = { name: string; growing: boolean; usual: Usual };
export const EMPTY: Person = { name: "", growing: false, usual: ALWAYS_HERE };

/** Blank lines are nobody. The list always ends with one blank line, so there is room for one more person. */
export const named = (people: Person[]) => people.filter((p) => p.name.trim());
export function renamed(people: Person[], at: number, name: string): Person[] {
  const next = people.map((p, i) => (i === at ? { ...p, name } : p));
  return next.every((p) => p.name.trim()) ? [...next, EMPTY] : next;
}
export function sameName(people: Person[]): boolean {
  const names = named(people).map((p) => p.name.trim().toLowerCase());
  return new Set(names).size < names.length;
}

/**
 * The argument of setup_eaters(). Adults start with the reference values; somebody who is still growing never gets a maximum,
 * and no numbers until someone enters them.
 */
export function setupArgument(people: Person[], me: Person): Json {
  const all = named(people);
  const eaters = all.map((person) => {
    const growing = person.growing && person !== me;
    return SetupEater.parse({
      id: crypto.randomUUID(),
      name: person.name.trim(),
      isMe: person === me,
      targetMode: growing ? "floor" : "range",
      target: growing ? null : STARTING_TARGET,
      usuallyAway: [],
    });
  });
  const rows = setupJson(eaters);
  if (!Array.isArray(rows)) throw new Error("setup_eaters needs a list");
  return rows.map((row, i) => ({
    ...(row as { [key: string]: Json }),
    usually_away: usualJson(all[i]?.usual ?? ALWAYS_HERE),
  }));
}

/** Somebody new, last in the order. `userId` = the signed-in adult who found no name to choose. */
export async function addPerson(
  supabase: Client,
  person: { name: string; position: number; userId: string | null },
): Promise<string> {
  const { data } = await supabase
    .from("eaters")
    .insert({
      name: person.name.slice(0, 40),
      position: person.position,
      user_id: person.userId,
    })
    .select("id")
    .single()
    .throwOnError();
  return data.id;
}
