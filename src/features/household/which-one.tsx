"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { todayIn } from "@/lib/dates";
import { createClient } from "@/lib/supabase/client";
import { AddField } from "@/ui/field";
import { addPerson, addStartingTarget } from "./people";
import { Screen, WhichOneScreen } from "./screen";

/** Asked once, when the second adult opens the app for the first time. */
export function WhichOne({
  free,
  count,
  userId,
  timezone,
}: {
  free: { id: string; name: string }[];
  /** How many people there are. */
  count: number;
  userId: string;
  timezone: string;
}) {
  const router = useRouter();
  const [chosen, setChosen] = useState<string | null>(null);
  const [problem, setProblem] = useState("");
  const [saving, startSaving] = useTransition();
  /** The same for every try, so that a second one does not add a second person. */
  const newId = useRef<string>(undefined);

  const answer = (save: () => Promise<string>) => {
    if (saving) return;
    startSaving(async () => {
      setProblem("");
      try {
        const outcome = await save();
        if (outcome === "saved" || outcome === "already")
          return router.replace("/");
        setProblem("Somebody just chose that name.");
        router.refresh();
      } catch {
        setProblem("Not saved. Try again.");
      }
      setChosen(null);
    });
  };
  const choose = (id: string) => {
    if (saving) return;
    setChosen(id);
    answer(async () => {
      const { data } = await createClient()
        .rpc("link_me", { p_eater_id: id })
        .throwOnError();
      return data;
    });
  };
  const add = (name: string) =>
    answer(async () => {
      newId.current ??= crypto.randomUUID();
      const id = newId.current;
      const supabase = createClient();
      await addPerson(supabase, { id, name, position: count, userId });
      // Whoever signs in is an adult, and adults have starting values.
      await addStartingTarget(supabase, id, todayIn(timezone));
      return "saved";
    });

  const label = free.length > 0 ? "Another name" : "Your name";
  const more = (
    <>
      <AddField label={label} placeholder={label} onSubmit={add} />
      {problem ? (
        <p className="pt-3 pl-axis" role="alert">
          {problem}
        </p>
      ) : null}
    </>
  );
  // Everybody who was named has an account already: there is no "which one".
  if (free.length === 0) return <Screen title="Who are you?">{more}</Screen>;
  return (
    <WhichOneScreen people={free} chosen={chosen} onChoose={choose}>
      {more}
    </WhichOneScreen>
  );
}
