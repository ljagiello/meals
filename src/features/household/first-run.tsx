"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { Json } from "@/domain/rpc";
import { checkOutcome, failureText } from "@/lib/outcome";
import { createClient } from "@/lib/supabase/client";
import { End, Heading, Page } from "@/ui/page";
import { CheckRow, Row } from "@/ui/row";
import {
  EMPTY,
  named,
  type Person,
  renamed,
  sameName,
  setupArgument,
} from "./people";
import { Screen, WhichOneScreen } from "./screen";
import { summary } from "./usual";
import { UsualSheet, UsualWeek } from "./usual-sheet";

const STEPS = ["names", "me", "growing", "usual", "start"] as const;
type Step = (typeof STEPS)[number];

/** Names, who is usually out, a few dishes to start with. One thing per screen; nothing is saved before the last one. */
export function FirstRun({ dishCount }: { dishCount: number }) {
  const [step, setStep] = useState<Step>("names");
  const [people, setPeople] = useState<Person[]>([EMPTY, EMPTY, EMPTY]);
  const [myLine, setMyLine] = useState<number | null>(null);
  const all = named(people);
  const chosen = myLine === null ? undefined : people[myLine];
  const me = all.length === 1 ? all[0] : chosen?.name.trim() ? chosen : null;

  // With one person there is nothing to ask about "me" or the others.
  const steps = STEPS.filter(
    (s) => all.length > 1 || (s !== "me" && s !== "growing"),
  );
  const go = (by: 1 | -1) =>
    setStep((now) => steps[steps.indexOf(now) + by] ?? now);
  const change = (person: Person, next: Partial<Person>) =>
    setPeople(people.map((p) => (p === person ? { ...p, ...next } : p)));

  const shared = { onBack: () => go(-1), onNext: () => go(1) };
  if (step === "names")
    return (
      <Names people={people} onChange={setPeople} onNext={shared.onNext} />
    );
  if (step === "me")
    return (
      <WhichOneScreen
        people={people.flatMap(({ name }, id) =>
          name.trim() ? [{ id, name }] : [],
        )}
        chosen={me ? myLine : null}
        onChoose={(line) => {
          setMyLine(line);
          go(1);
        }}
        onBack={shared.onBack}
      />
    );
  if (step === "growing")
    return (
      <Screen
        title="Who is still growing?"
        note="Such as a teenager."
        {...shared}
      >
        {people.map((person, i) =>
          person.name.trim() && person !== me ? (
            <CheckRow
              // biome-ignore lint/suspicious/noArrayIndexKey: see above
              key={i}
              checked={person.growing}
              onToggle={() => change(person, { growing: !person.growing })}
            >
              {person.name}
            </CheckRow>
          ) : null,
        )}
      </Screen>
    );
  if (step === "usual" && me && all.length === 1)
    return (
      <Screen
        title="When are you usually out?"
        note="Such as lunch at work."
        {...shared}
      >
        <div className="pt-3">
          <UsualWeek
            usual={me.usual}
            onChange={(usual) => change(me, { usual })}
          />
        </div>
      </Screen>
    );
  if (step === "usual")
    return <UsualStep people={people} onChange={change} {...shared} />;
  return (
    <Start
      dishCount={dishCount}
      onBack={shared.onBack}
      argument={() => setupArgument(people, me ?? EMPTY)}
    />
  );
}

function Names({
  people,
  onChange,
  onNext,
}: {
  people: Person[];
  onChange: (people: Person[]) => void;
  onNext: () => void;
}) {
  const twice = sameName(people);
  const ready = named(people).length > 0 && !twice;
  return (
    <Page>
      <div className="bar" />
      <form
        className="flex flex-1 flex-col"
        onSubmit={(event) => {
          event.preventDefault();
          if (ready) onNext();
        }}
      >
        <Heading>Who eats here?</Heading>
        {people.map((person, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a line stays the same person while its name is typed
          <div key={i} className="field">
            <span className="left" aria-hidden="true">
              {person.name ? "" : "+"}
            </span>
            <input
              aria-label={`Name ${i + 1}`}
              placeholder="Name"
              value={person.name}
              maxLength={40}
              autoComplete="off"
              autoCapitalize="words"
              enterKeyHint="next"
              onChange={(event) =>
                onChange(renamed(people, i, event.currentTarget.value))
              }
              onKeyDown={(event) => {
                // Return goes to the next line; on a blank line it goes on, like the button.
                if (event.key !== "Enter" || !person.name.trim()) return;
                event.preventDefault();
                const inputs =
                  event.currentTarget.form?.querySelectorAll("input");
                inputs?.[i + 1]?.focus();
              }}
            />
          </div>
        ))}
        {twice ? (
          <p className="pt-3 pl-axis" role="alert">
            Two people have the same name.
          </p>
        ) : null}
        <End>
          <button type="submit" className="main" disabled={!ready}>
            Next
          </button>
        </End>
      </form>
    </Page>
  );
}

function UsualStep({
  people,
  onChange,
  onBack,
  onNext,
}: {
  people: Person[];
  onChange: (person: Person, next: Partial<Person>) => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [line, setLine] = useState(0);
  const person = people[line] ?? EMPTY;
  return (
    <Screen
      title="Who is usually out?"
      note="Such as lunch at school."
      onBack={onBack}
      onNext={onNext}
    >
      {people.map((p, i) =>
        p.name.trim() ? (
          <Row
            // biome-ignore lint/suspicious/noArrayIndexKey: see above
            key={i}
            note={summary(p.usual) || "never"}
            onClick={() => {
              setLine(i);
              setOpen(true);
            }}
          >
            {p.name}
          </Row>
        ) : null,
      )}
      <UsualSheet
        open={open}
        name={person.name}
        usual={person.usual}
        onChange={(usual) => onChange(person, { usual })}
        onClose={() => setOpen(false)}
      />
    </Screen>
  );
}

/** The only screen that saves. Everything before it can be changed with Back. */
function Start({
  dishCount,
  argument,
  onBack,
}: {
  dishCount: number;
  argument: () => Json;
  onBack: () => void;
}) {
  const router = useRouter();
  const [dishes, setDishes] = useState(true);
  const [problem, setProblem] = useState("");
  const [saving, startSaving] = useTransition();

  const finish = () =>
    startSaving(async () => {
      setProblem("");
      try {
        const supabase = createClient();
        const { data: people } = await supabase
          .from("eaters")
          .select("id")
          .throwOnError();
        if (people.length === 0) {
          // The names come last: they end the setup. Whoever has to stop before that starts over, and no dish is there twice.
          if (dishes) {
            const { addStarterContent } = await import(
              "@/content/add-starter-content"
            );
            await addStarterContent(supabase);
          }
          const { data } = await supabase
            .rpc("setup_eaters", { p: argument() })
            .throwOnError();
          checkOutcome(data);
        }
        // If the other phone was faster, its names count, and this page asks who this is.
        router.replace("/");
      } catch (error) {
        setProblem(
          error instanceof Error ? failureText(error) : "Not saved. Try again.",
        );
      }
    });

  return (
    <Page>
      <div className="bar">
        {saving ? null : (
          <button type="button" className="link" onClick={onBack}>
            Back
          </button>
        )}
      </div>
      <Heading>Dishes to start with</Heading>
      <CheckRow checked={dishes} onToggle={() => setDishes(!dishes)}>
        {dishCount} simple dishes
      </CheckRow>
      <End>
        {problem ? (
          <p className="pb-3 text-center" role="alert">
            {problem}
          </p>
        ) : null}
        <button
          type="button"
          className="main"
          disabled={saving}
          onClick={finish}
        >
          {saving ? "Saving" : "Done"}
        </button>
      </End>
    </Page>
  );
}
