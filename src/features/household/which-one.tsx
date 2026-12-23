"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";
import { AddField } from "@/ui/field";
import { Heading, Page } from "@/ui/page";
import { Row } from "@/ui/row";
import { addPerson } from "./people";

/** Asked once, when the second adult opens the app for the first time. */
export function WhichOne({
  free,
  count,
  userId,
}: {
  free: { id: string; name: string }[];
  /** How many people there are. */
  count: number;
  userId: string;
}) {
  const router = useRouter();
  const [problem, setProblem] = useState("");
  const [saving, startSaving] = useTransition();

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
    });
  };

  return (
    <Page>
      <div className="bar" />
      <Heading>Which one are you?</Heading>
      {free.map(({ id, name }) => (
        <Row
          key={id}
          onClick={() =>
            answer(async () => {
              const { data } = await createClient()
                .rpc("link_me", { p_eater_id: id })
                .throwOnError();
              return data;
            })
          }
        >
          {name}
        </Row>
      ))}
      <AddField
        label="Another name"
        placeholder="Another name"
        onSubmit={(name) =>
          answer(async () => {
            await addPerson(createClient(), {
              id: crypto.randomUUID(),
              name,
              position: count,
              userId,
            });
            return "saved";
          })
        }
      />
      {problem ? (
        <p className="pt-3 pl-axis" role="alert">
          {problem}
        </p>
      ) : null}
    </Page>
  );
}
