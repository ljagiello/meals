"use client";

import { useMutation } from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { resizePlannedMeals } from "@/features/meals/resize-meals";
import { addDays, type IsoDate } from "@/lib/dates";
import { type Eater, useHousehold } from "@/lib/household";
import { useSettle } from "@/lib/live-query";
import { failureText } from "@/lib/outcome";
import { createClient } from "@/lib/supabase/client";
import { End } from "@/ui/page";
import { useToast } from "@/ui/toast";
import { exactCalories, exactGrams, monthDay } from "./format";
import {
  inEffect,
  isStartingValue,
  newTarget,
  problemWith,
  STARTING_TARGET,
  type Target,
  type TargetVersion,
  type Typed,
  upcoming,
} from "./targets";

type Person = Eater & { versions: TargetVersion[] };

const OLD_PORTIONS =
  "Saved, but the planned meals still have their old portions.";
const INPUT =
  "h-11 border-b border-line bg-transparent focus:border-accent outline-0";

function start({ targetMode, versions }: Person, today: IsoDate): Typed {
  // Nobody makes up a lowest amount for somebody else: those fields stay empty until someone fills them in.
  const now =
    inEffect(versions, today) ??
    (targetMode === "range" ? STARTING_TARGET : null);
  if (!now) return { kcal: "", proteinG: "", reviewOn: "" };
  return {
    kcal: exactCalories(targetMode === "floor" ? now.kcalMin : now.kcalTarget),
    proteinG: String(now.proteinG),
    reviewOn: now.reviewOn ?? "",
  };
}

function sinceWhen({ targetMode, versions }: Person, today: IsoDate) {
  if (targetMode === "range" && isStartingValue(versions))
    return "starting value";
  const now = inEffect(versions, today);
  return now ? `since ${monthDay(now.from)}` : null;
}

const toJson = (eaterId: string, target: Target) => ({
  eater_id: eaterId,
  kcal_min: target.kcalMin,
  kcal_target: target.kcalTarget,
  kcal_max: target.kcalMax,
  protein_g: target.proteinG,
  carbs_g: target.carbsG,
  fat_g: target.fatG,
  fiber_g: target.fiberG,
  review_on: target.reviewOn,
});

function Field({
  person,
  name,
  unit,
  ...input
}: {
  person: string;
  name: string;
  unit?: string;
  value: string;
  onChange: (value: string) => void;
  type?: "date";
  min?: string;
}) {
  const { onChange, type, ...rest } = input;
  return (
    <label className="row">
      <span className="what">{name}</span>
      <input
        {...rest}
        type={type ?? "text"}
        inputMode={type ? undefined : "decimal"}
        autoComplete="off"
        aria-label={`${person}: ${name}`}
        className={`${INPUT} ${type ? "w-40" : "w-20"} text-right`}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
      {type ? null : <span className="note w-7">{unit}</span>}
    </label>
  );
}

type Rows = { from: IsoDate; rows: ReturnType<typeof toJson>[] };

/** Saves new targets, then gives the meals that are already planned their new portions. "Saved" means both. */
export function TargetsForm({
  people,
  today,
}: {
  people: Person[];
  today: IsoDate;
}) {
  const toast = useToast();
  const settle = useSettle("nutrition");
  const household = useHousehold();
  const shared = {
    mutationKey: ["nutrition"],
    scope: { id: "nutrition" },
    onSettled: settle,
  };
  const isOpen = useRef(true);
  useEffect(() => {
    isOpen.current = true;
    return () => {
      isOpen.current = false;
    };
  }, []);
  const resize = useMutation({
    ...shared,
    mutationFn: () =>
      resizePlannedMeals(createClient(), household, household.today),
    onSuccess: () => toast({ text: "Saved" }),
    // This page says it below. Somebody who has left it already must hear it, too.
    onError: () => {
      if (!isOpen.current) toast({ text: OLD_PORTIONS, action: tryAgain });
    },
  });
  const tryAgain = { label: "Try again", run: () => resize.mutate() };
  const save = useMutation({
    ...shared,
    mutationFn: async ({ from, rows }: Rows) => {
      const { error } = await createClient().rpc("set_targets", {
        p_from: from,
        p: rows,
      });
      if (error) throw error;
    },
    onSuccess: () => resize.mutate(),
    onError: (error) => toast({ text: failureText(error) }),
  });
  const isSaving = save.isPending || resize.isPending;
  return (
    // New numbers from this or the other phone start the fields afresh. What went wrong stays.
    <Fields
      key={JSON.stringify(people)}
      people={people}
      today={today}
      isSaving={isSaving}
      onSave={save.mutate}
    >
      {resize.isError && !isSaving ? (
        <div className="pb-3 text-center" role="alert">
          <p>{OLD_PORTIONS}</p>
          <button type="button" className="link" onClick={tryAgain.run}>
            {tryAgain.label}
          </button>
        </div>
      ) : null}
    </Fields>
  );
}

function Fields({
  people,
  today,
  isSaving,
  onSave,
  children,
}: {
  people: Person[];
  today: IsoDate;
  isSaving: boolean;
  onSave: (rows: Rows) => void;
  children: ReactNode;
}) {
  const before = new Map(
    people.map((person) => [person.id, start(person, today)]),
  );
  const [typed, setTyped] = useState(before);
  const [from, setFrom] = useState(today);
  const [problem, setProblem] = useState<string | null>(null);

  const changed = people.filter((person) => {
    const was = before.get(person.id);
    const is = typed.get(person.id);
    return (
      was?.kcal !== is?.kcal ||
      was?.proteinG !== is?.proteinG ||
      was?.reviewOn !== is?.reviewOn
    );
  });

  const submit = () => {
    if (from < today) return setProblem("From: today or later.");
    const rows = [];
    for (const person of changed) {
      const now = typed.get(person.id);
      if (!now) continue;
      const wrong = problemWith(now);
      if (wrong) return setProblem(`${person.name}, ${wrong}`);
      rows.push(
        toJson(
          person.id,
          newTarget(person.targetMode, now, inEffect(person.versions, today)),
        ),
      );
    }
    setProblem(null);
    onSave({ from, rows });
  };

  return (
    <form
      className="flex flex-1 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {people.map((person) => {
        const values = typed.get(person.id) ?? start(person, today);
        const set = (part: Partial<Typed>) =>
          setTyped(new Map(typed).set(person.id, { ...values, ...part }));
        const lowest = person.targetMode === "floor" ? ", at least" : "";
        const note = sinceWhen(person, today);
        const next = upcoming(person.versions, today);
        return (
          <section className="section" key={person.id}>
            <div className="flex items-baseline justify-between">
              <h2>{person.name}</h2>
              {note ? <span className="small">{note}</span> : null}
            </div>
            <Field
              person={person.name}
              name={`Calories${lowest}`}
              unit="kcal"
              value={values.kcal}
              onChange={(kcal) => set({ kcal })}
            />
            <Field
              person={person.name}
              name={`Protein${lowest}`}
              unit="g"
              value={values.proteinG}
              onChange={(proteinG) => set({ proteinG })}
            />
            {person.targetMode === "floor" ? (
              <Field
                person={person.name}
                name="Look again on"
                type="date"
                min={addDays(today, 1)}
                value={values.reviewOn}
                onChange={(reviewOn) => set({ reviewOn })}
              />
            ) : null}
            {next ? (
              <p className="small">
                From {monthDay(next.from)}:{" "}
                {exactCalories(
                  person.targetMode === "floor"
                    ? next.kcalMin
                    : next.kcalTarget,
                )}{" "}
                kcal, {exactGrams(next.proteinG)} of protein
              </p>
            ) : null}
          </section>
        );
      })}
      <section className="section">
        <label className="row">
          <span className="what">New numbers from</span>
          <input
            type="date"
            required
            min={today}
            value={from}
            className={`${INPUT} w-40 text-right`}
            onChange={(event) => setFrom(event.currentTarget.value)}
          />
        </label>
      </section>
      <End>
        {/* Here, because the bar covers the end of the page on a small phone. */}
        {problem ? (
          <p className="pb-3 text-center" role="alert">
            {problem}
          </p>
        ) : (
          children
        )}
        <button
          type="submit"
          className="main"
          disabled={changed.length === 0 || isSaving}
        >
          Save
        </button>
      </End>
    </form>
  );
}
