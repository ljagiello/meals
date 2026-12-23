"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { type ReactNode, useState, useTransition } from "react";
import type { Json } from "@/domain/rpc";
import { checkOutcome, failureText } from "@/lib/outcome";
import { createClient } from "@/lib/supabase/client";
import { End, Heading, Page } from "@/ui/page";
import { CheckRow, Choices, Row } from "@/ui/row";
import {
  EMPTY,
  named,
  type Person,
  renamed,
  sameName,
  setupArgument,
} from "./people";
import { summary } from "./usual";
import { UsualSheet } from "./usual-sheet";

const STEPS = ["names", "me", "growing", "usual", "start"] as const;
type Step = (typeof STEPS)[number];

/** Names, who usually eats elsewhere, a few dishes to start with. One thing per screen; nothing is saved before the last one. */
export function FirstRun({
  userId,
  dishCount,
}: {
  userId: string;
  dishCount: number;
}) {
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
      <Screen title="Which one are you?" onBack={shared.onBack}>
        <Choices label="Which one are you?">
          {people.map((person, i) =>
            person.name.trim() ? (
              <CheckRow
                // biome-ignore lint/suspicious/noArrayIndexKey: a person is a line of the first screen
                key={i}
                role="radio"
                checked={person === me}
                onToggle={() => {
                  setMyLine(i);
                  go(1);
                }}
              >
                {person.name}
              </CheckRow>
            ) : null,
          )}
        </Choices>
      </Screen>
    );
  if (step === "growing")
    return (
      <Screen title="Who is still growing?" {...shared}>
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
  if (step === "usual")
    return <UsualStep people={people} onChange={change} {...shared} />;
  return (
    <Start
      userId={userId}
      dishCount={dishCount}
      onBack={shared.onBack}
      argument={() => setupArgument(people, me ?? EMPTY)}
    />
  );
}

function Screen({
  title,
  note,
  onBack,
  onNext,
  children,
}: {
  title: string;
  note?: string;
  onBack?: () => void;
  onNext?: () => void;
  children: ReactNode;
}) {
  return (
    <Page>
      <div className="bar">
        {onBack ? (
          <button type="button" className="link" onClick={onBack}>
            Back
          </button>
        ) : null}
      </div>
      <Heading>{title}</Heading>
      {note ? <p className="small pl-axis">{note}</p> : null}
      {children}
      {onNext ? (
        <End>
          <button type="button" className="main" onClick={onNext}>
            Next
          </button>
        </End>
      ) : null}
    </Page>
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
      title="Who usually eats elsewhere?"
      note="Such as lunch at school."
      onBack={onBack}
      onNext={onNext}
    >
      {people.map((p, i) =>
        p.name.trim() ? (
          <Row
            // biome-ignore lint/suspicious/noArrayIndexKey: see above
            key={i}
            note={summary(p.usual)}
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
  userId,
  dishCount,
  argument,
  onBack,
}: {
  userId: string;
  dishCount: number;
  argument: () => Json;
  onBack: () => void;
}) {
  const router = useRouter();
  const [dishes, setDishes] = useState(true);
  const [created, setCreated] = useState(false);
  const [problem, setProblem] = useState("");
  const [saving, startSaving] = useTransition();

  const finish = (then: Route) =>
    startSaving(async () => {
      setProblem("");
      try {
        const supabase = createClient();
        if (!created) {
          const { data } = await supabase
            .rpc("setup_eaters", { p: argument() })
            .throwOnError();
          if (checkOutcome(data) === "already_set_up") {
            // An answer that got lost on the way, or the other phone was faster. Then its names count, and its dishes are there.
            const { data: mine } = await supabase
              .from("eaters")
              .select("id")
              .eq("user_id", userId)
              .throwOnError();
            if (mine.length === 0) return router.replace("/");
          }
          setCreated(true);
        }
        if (dishes) {
          const { addStarterContent } = await import(
            "@/content/add-starter-content"
          );
          await addStarterContent(supabase); // adds only what is missing, so it can be tried again
        }
        router.replace(then);
      } catch (error) {
        setProblem(
          error instanceof Error ? failureText(error) : "Not saved. Try again.",
        );
      }
    });

  return (
    <Page>
      <div className="bar">
        {created || saving ? null : (
          <button type="button" className="link" onClick={onBack}>
            Back
          </button>
        )}
      </div>
      <Heading>Dishes to start with</Heading>
      <CheckRow checked={dishes} onToggle={() => setDishes(!dishes)}>
        {dishCount} simple dishes
      </CheckRow>
      <div className="section">
        <Row note="set up later" onClick={() => finish("/targets")}>
          Nutrition
        </Row>
      </div>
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
          onClick={() => finish("/")}
        >
          {saving ? "Saving" : "Done"}
        </button>
      </End>
    </Page>
  );
}
