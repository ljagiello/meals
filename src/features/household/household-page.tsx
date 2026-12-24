"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, useTransition } from "react";
import { signOut } from "@/app/login/actions";
import { RECIPE_UNITS, type RecipeUnits } from "@/domain/recipe-units";
import { type Eater, type Store, useHousehold } from "@/lib/household";
import { useSettle } from "@/lib/live-query";
import { checkOutcome, failureText } from "@/lib/outcome";
import { createClient } from "@/lib/supabase/client";
import { AddField } from "@/ui/field";
import { BackBar, Columns, Heading, Page } from "@/ui/page";
import { CheckRow, Choices, Row } from "@/ui/row";
import { Sheet } from "@/ui/sheet";
import { useToast } from "@/ui/toast";
import { Command } from "./command";
import { deleteHistory, download, historyFile } from "./history";
import { NameField } from "./name-field";
import { addPerson } from "./people";
import { PersonSheet } from "./person-sheet";
import { zoneChoices, zoneName } from "./time-zones";
import { useSettings } from "./use-change";
import { summary, type Usual, usualJson, usualOf } from "./usual";

const USUAL = ["meals", "usual"] as const;

export function HouseholdPage() {
  const settings = useSettings();
  return (
    <Page wide>
      <BackBar href="/" inTopLine />
      <Columns>
        <div className="wide:pt-[26px]">
          <People {...settings} />
        </div>
        <Shops {...settings} />
        <div className="section">
          <Units {...settings} />
          <TimeZone {...settings} />
          <SignOut />
        </div>
      </Columns>
    </Page>
  );
}

type Shared = ReturnType<typeof useSettings>;

function useUsual() {
  const { today } = useHousehold();
  const client = useQueryClient();
  const toast = useToast();
  const { data } = useQuery({
    queryKey: USUAL,
    queryFn: async () => {
      const { data } = await createClient()
        .from("usual_meals")
        .select("eater_id, weekday, slot, effective_from, is_away, size")
        .throwOnError();
      return data;
    },
  });
  const settle = useSettle("meals");
  const { mutate } = useMutation({
    mutationKey: ["meals"],
    scope: { id: "meals" },
    mutationFn: async ({ id, usual }: { id: string; usual: Usual }) => {
      await createClient()
        .rpc("set_usual_meals", { p_eater_id: id, p: usualJson(usual) })
        .throwOnError();
    },
    onMutate: async ({ id, usual }) => {
      await client.cancelQueries({ queryKey: USUAL });
      const others = (data ?? []).filter((row) => row.eater_id !== id);
      client.setQueryData(USUAL, [
        ...others,
        ...usual.away.map((meal) => ({
          ...meal,
          eater_id: id,
          effective_from: today,
          is_away: true,
          size: usual.size,
        })),
      ]);
    },
    onError: (error) => toast({ text: failureText(error) }),
    onSettled: settle,
  });
  return {
    of: (id: string) => data && usualOf(data, id, today),
    set: (id: string, usual: Usual) => mutate({ id, usual }),
  };
}

function People({ eaters, change }: Shared) {
  const { userId, today } = useHousehold();
  const client = useQueryClient();
  const toast = useToast();
  const usual = useUsual();
  const [id, setId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const person = eaters.find((eater) => eater.id === id);

  const rename = (eater: Eater, name: string) => {
    const save = (value: string) =>
      change(
        {
          eaters: eaters.map((e) =>
            e.id === eater.id ? { ...e, name: value } : e,
          ),
        },
        () =>
          createClient()
            .from("eaters")
            .update({ name: value })
            .eq("id", eater.id)
            .throwOnError(),
      );
    save(name);
  };
  const run = async (work: () => Promise<string | null>) => {
    try {
      const text = await work();
      if (text) toast({ text });
    } catch {
      toast({ text: "That didn’t work. Try again." });
    }
  };

  return (
    <>
      <Heading>Household</Heading>
      {eaters.map((eater) => {
        const elsewhere = usual.of(eater.id);
        return (
          <Row
            key={eater.id}
            note={elsewhere ? summary(elsewhere) : null}
            onClick={() => {
              setId(eater.id);
              setOpen(true);
            }}
          >
            {eater.name}
          </Row>
        );
      })}
      <AddField
        label="Add a name"
        placeholder="Add a name"
        onSubmit={(name) => {
          const id = crypto.randomUUID();
          const added = {
            id,
            name,
            targetMode: "range",
            userId: null,
          } as const;
          change({ eaters: [...eaters, added] }, async () => {
            await addPerson(createClient(), {
              id,
              name,
              position: eaters.length,
              userId: null,
            });
            toast({
              text: `${name} added`,
              undo: () =>
                change({ eaters }, () =>
                  createClient()
                    .from("eaters")
                    .delete()
                    .eq("id", id)
                    .throwOnError(),
                ),
            });
          });
        }}
      />
      {person ? (
        <PersonSheet
          person={person}
          open={open}
          usual={usual.of(person.id)}
          canBeMe={person.userId === null}
          onClose={() => setOpen(false)}
          onRename={(name) => rename(person, name)}
          onUsual={(next) => usual.set(person.id, next)}
          onMe={() =>
            change(
              {
                eaters: eaters.map((e) => ({
                  ...e,
                  userId:
                    e.id === person.id
                      ? userId
                      : e.userId === userId
                        ? null
                        : e.userId,
                })),
              },
              async () => {
                const { data } = await createClient()
                  .rpc("link_me", { p_eater_id: person.id })
                  .throwOnError();
                checkOutcome(data);
              },
            )
          }
          onCopy={() =>
            run(async () => {
              download(await historyFile(createClient(), person, today));
              return null;
            })
          }
          onDelete={() =>
            run(async () => {
              await deleteHistory(createClient(), person.id, today);
              await client.invalidateQueries();
              return `${person.name}’s food history is deleted`;
            })
          }
        />
      ) : null}
    </>
  );
}

function Shops({ stores, change }: Shared) {
  const toast = useToast();
  const [id, setId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const at = stores.findIndex((store) => store.id === id);
  const shop = stores[at];

  const reorder = (next: Store[]) =>
    change({ stores: next }, () =>
      createClient()
        .rpc("order_stores", { p_ids: next.map((store) => store.id) })
        .throwOnError(),
    );
  const move = (by: 1 | -1) => {
    const other = stores[at + by];
    if (!shop || !other) return;
    reorder(
      stores.map((store) =>
        store === shop ? other : store === other ? shop : store,
      ),
    );
  };

  return (
    <div className="section">
      <Heading>Shops</Heading>
      {stores.map((store) => (
        <Row
          key={store.id}
          onClick={() => {
            setId(store.id);
            setOpen(true);
          }}
        >
          {store.name}
        </Row>
      ))}
      <AddField
        label="Add a shop"
        placeholder="Add a shop"
        onSubmit={(text) => {
          const name = text.slice(0, 60);
          const id = crypto.randomUUID();
          const position = Math.max(0, ...stores.map((s) => s.position)) + 1;
          change({ stores: [...stores, { id, name, position }] }, async () => {
            await createClient()
              .from("stores")
              .insert({ id, name, position })
              .throwOnError();
            toast({
              text: `${name} added`,
              undo: () =>
                change({ stores }, () =>
                  createClient()
                    .from("stores")
                    .delete()
                    .eq("id", id)
                    .throwOnError(),
                ),
            });
          });
        }}
      />
      {shop ? (
        <Sheet open={open} onClose={() => setOpen(false)} title={shop.name}>
          <NameField
            key={shop.id}
            name={shop.name}
            maxLength={60}
            onSave={(name) =>
              change(
                {
                  stores: stores.map((s) =>
                    s.id === shop.id ? { ...s, name } : s,
                  ),
                },
                () =>
                  createClient()
                    .from("stores")
                    .update({ name })
                    .eq("id", shop.id)
                    .throwOnError(),
              )
            }
          />
          {at > 0 ? <Command onClick={() => move(-1)}>Move up</Command> : null}
          {at < stores.length - 1 ? (
            <Command onClick={() => move(1)}>Move down</Command>
          ) : null}
        </Sheet>
      ) : null}
    </div>
  );
}

const UNITS: Record<RecipeUnits, string> = {
  metric: "Grams",
  us: "Pounds and ounces",
};

function Units({ recipeUnits, change }: Shared) {
  const [open, setOpen] = useState(false);
  const save = (units: RecipeUnits) =>
    change({ recipeUnits: units }, () =>
      createClient()
        .from("households")
        .update({ recipe_units: units })
        .not("id", "is", null) // the access rules leave only this household
        .throwOnError(),
    );
  return (
    <>
      <Row note={UNITS[recipeUnits]} onClick={() => setOpen(true)}>
        Recipes in
      </Row>
      <Sheet open={open} onClose={() => setOpen(false)} title="Recipes in">
        <Choices label="Recipes in">
          {RECIPE_UNITS.map((units) => (
            <CheckRow
              key={units}
              role="radio"
              checked={units === recipeUnits}
              onToggle={() => save(units)}
            >
              {UNITS[units]}
            </CheckRow>
          ))}
        </Choices>
      </Sheet>
    </>
  );
}

function TimeZone({ timezone, change }: Shared) {
  const [open, setOpen] = useState(false);
  const save = (zone: string) =>
    change({ timezone: zone }, () =>
      createClient()
        .from("households")
        .update({ timezone: zone })
        .not("id", "is", null) // the access rules leave only this household
        .throwOnError(),
    );
  return (
    <>
      <Row note={zoneName(timezone)} onClick={() => setOpen(true)}>
        Time zone
      </Row>
      <Sheet open={open} onClose={() => setOpen(false)} title="Time zone">
        <Choices label="Time zone">
          {zoneChoices(timezone).map(({ zone, name }) => (
            <CheckRow
              key={name}
              role="radio"
              checked={zone === timezone}
              onToggle={() => save(zone)}
            >
              {name}
            </CheckRow>
          ))}
        </Choices>
      </Sheet>
    </>
  );
}

function SignOut() {
  const [leaving, startLeaving] = useTransition();
  return (
    <Command onClick={() => startLeaving(() => signOut())}>
      {leaving ? "Signing out" : "Sign out"}
    </Command>
  );
}
