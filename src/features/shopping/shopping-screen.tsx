"use client";

import { useEffect, useState } from "react";
import {
  aisleOf,
  amountText,
  daysText,
  groupLines,
  isAtLeast,
  likelyShop,
  lineView,
  nameOf,
  nameText,
  readTyped,
  restToFreeze,
  type ShopLine,
  tickTotal,
  whoIsHere,
} from "@/domain/shopping";
import { addDays } from "@/lib/dates";
import { useHousehold } from "@/lib/household";
import { AddField } from "@/ui/field";
import { Heading, Page } from "@/ui/page";
import { CheckRow, Row } from "@/ui/row";
import { useToast } from "@/ui/toast";
import { dayName } from "./day-name";
import { DaysSheet } from "./days-sheet";
import { LineSheet } from "./line-sheet";
import { usePlannedDays, useShopping } from "./use-shopping";
import { useSingleTaps } from "./use-single-taps";

/** The time, for "is here", which ends after two hours. Null until the page runs on the phone. */
function useMinute() {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const update = () => setNow(Date.now());
    update();
    const timer = setInterval(update, 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** One list for the whole household, shop by shop. */
export function ShoppingScreen() {
  const { today, eaters, stores, userId } = useHousehold();
  const { shopping, unsent, isLost, retry, change } = useShopping();
  const planned = usePlannedDays();
  const toast = useToast();
  const now = useMinute();
  const [edit, setEdit] = useState(false);
  const [lineId, setLineId] = useState<string | null>(null);
  const [daysOpen, setDaysOpen] = useState(false);
  useSingleTaps();

  if (!shopping)
    return (
      <Page tabs>
        {isLost ? (
          <Start
            text="The list did not load"
            button="Try again"
            onTap={retry}
          />
        ) : null}
      </Page>
    );
  const { list, lines } = shopping;
  if (!list)
    return (
      <Page tabs>
        <Start
          text="No shopping list"
          button="Make a list"
          disabled={!planned.data || unsent.length > 0}
          onTap={() =>
            change({
              kind: "days",
              dates: planned.data?.map(({ date }) => date) ?? [],
            })
          }
        />
        <Waiting unsent={unsent} />
      </Page>
    );

  const { shops, maybe, notNeeded } = groupLines(lines, stores);
  const isUnsent = (line: ShopLine) =>
    unsent.some((c) => "item" in c && c.item === line.id);
  // A day whose meals were canceled or removed stays in the list, for the case that they come back, and is not named.
  const upcoming = list.dates.filter(
    (date) =>
      date >= today && (planned.data?.some((day) => day.date === date) ?? true),
  );
  const chosenLine = lines.find(({ id }) => id === lineId);

  const add = (text: string) => {
    const { label, note } = readTyped(text);
    const aisle = aisleOf(label);
    const item = crypto.randomUUID();
    change({
      kind: "add",
      item,
      label,
      note,
      aisle,
      likelyStoreId: likelyShop(aisle, lines, stores),
      storeId: null,
    });
    toast({
      text: `${label}: added`,
      undo: () => change({ kind: "remove", item, label }),
    });
  };
  const tap = (line: ShopLine, storeId: string | null) => {
    const { id: item, label } = line;
    if (lineView(line) === "done") {
      const boughtG = line.beforeG;
      change({ kind: "tick", item, label, checked: false, boughtG, storeId });
      return;
    }
    const boughtG = tickTotal(line);
    change({ kind: "tick", item, label, checked: true, boughtG, storeId });
    const grams = restToFreeze(line);
    if (grams > 0)
      toast({
        text: "Freeze the rest?",
        action: {
          label: "Freeze",
          run: () => change({ kind: "freeze", item, label, grams }),
        },
      });
  };
  const answer = (line: ShopLine, enough: boolean) => {
    const { id: item, label } = line;
    const id = change({ kind: "answer", item, label, enough });
    toast({
      text: `${label}: ${enough ? "at home" : "on the list"}`,
      undo: () => change({ kind: "takeBack", item, label, answer: id, line }),
    });
  };
  const remove = (line: ShopLine) => {
    const { id: item, label, note, aisle, storeId } = line;
    change({ kind: "remove", item, label });
    toast({
      text: `${label}: removed`,
      undo: () =>
        change({
          kind: "add",
          item: crypto.randomUUID(),
          label,
          note,
          aisle,
          likelyStoreId: storeId,
          storeId,
        }),
    });
  };
  const finish = () => {
    change({ kind: "finish", list: list.id });
    setEdit(false);
    toast({
      text: "List finished",
      undo: () => change({ kind: "reopen", list, lines }),
    });
  };

  return (
    <Page tabs>
      <div className="pt-5">
        <AddField
          label="Add something"
          placeholder="Add something"
          onSubmit={add}
          after={
            <button
              type="button"
              className="link justify-end"
              onClick={() => setEdit(!edit)}
            >
              {edit ? "Done" : "Edit"}
            </button>
          }
        />
      </div>
      <div className="list">
        {shops.map(({ shop, lines: inShop }) => {
          const here = shop
            ? whoIsHere(shopping, shop.id, userId, now ?? 0)
                .map((id) => nameOf(id, eaters))
                .filter((name) => name !== null)
            : [];
          return (
            <section className="section" key={shop?.id ?? "none"}>
              <Heading
                note={here.length > 0 && `${here.join(" and ")} is here`}
              >
                {shop?.name ?? "Any shop"}
              </Heading>
              {inShop.map((line) =>
                edit ? (
                  <Row
                    key={line.id}
                    left={amountText(line)}
                    action="Move"
                    onClick={() => setLineId(line.id)}
                  >
                    {nameText(line)}
                  </Row>
                ) : (
                  <CheckRow
                    key={line.id}
                    left={amountText(line)}
                    checked={lineView(line) === "done"}
                    onToggle={() => tap(line, shop?.id ?? null)}
                    note={
                      isUnsent(line)
                        ? "not sent"
                        : lineView(line) === "open_more"
                          ? "more"
                          : isAtLeast(line)
                            ? "or more"
                            : line.checkedBy !== userId &&
                              nameOf(line.checkedBy, eaters)
                    }
                  >
                    {nameText(line)}
                  </CheckRow>
                ),
              )}
            </section>
          );
        })}
      </div>
      {maybe.length > 0 ? (
        <section className="section">
          <Heading>Maybe at home</Heading>
          {maybe.map((line) => (
            <Row
              key={line.id}
              left={amountText(line)}
              note={isAtLeast(line) && "or more"}
              action={edit ? "Move" : "Buy"}
              onClick={() => (edit ? setLineId(line.id) : answer(line, false))}
            >
              {nameText(line)}
            </Row>
          ))}
        </section>
      ) : null}
      {notNeeded.length > 0 ? (
        <section className="section">
          <Heading>Bought, not needed now</Heading>
          {notNeeded.map((line) => (
            <Row key={line.id} left={amountText(line)}>
              {nameText(line)}
            </Row>
          ))}
        </section>
      ) : null}
      {lines.length === 0 ? <Row>Nothing to buy</Row> : null}
      <section className="section">
        <Row left="For" onClick={() => setDaysOpen(true)}>
          {daysText(upcoming, dayName) || "No days"}
        </Row>
        <Row onClick={finish}>Finish this list</Row>
      </section>
      <Waiting unsent={unsent} />

      {chosenLine ? (
        <LineSheet
          line={chosenLine}
          open
          onClose={() => setLineId(null)}
          onMove={(storeId) =>
            change({
              kind: "move",
              item: chosenLine.id,
              label: chosenLine.label,
              storeId,
            })
          }
          onHave={() => {
            setLineId(null);
            answer(chosenLine, true);
          }}
          onRemove={() => {
            setLineId(null);
            remove(chosenLine);
          }}
        />
      ) : null}
      <DaysSheet
        open={daysOpen}
        onClose={() => setDaysOpen(false)}
        days={planned.data ?? []}
        chosen={list.dates}
        // Older days say what was bought for them; after two weeks nobody asks.
        onChange={(dates) =>
          change({
            kind: "days",
            dates: dates.filter((date) => date >= addDays(today, -14)),
          })
        }
      />
    </Page>
  );
}

/** Nothing here yet: one line and one button. */
function Start({
  text,
  button,
  disabled = false,
  onTap,
}: {
  text: string;
  button: string;
  disabled?: boolean;
  onTap: () => void;
}) {
  return (
    <div className="pt-11 pl-axis">
      <h1>{text}</h1>
      <button
        type="button"
        className="main mt-[18px]"
        disabled={disabled}
        onClick={onTap}
      >
        {button}
      </button>
    </div>
  );
}

/** Stands above the tabs, so it never moves the rows under a finger. */
function Waiting({
  unsent,
}: {
  unsent: ReturnType<typeof useShopping>["unsent"];
}) {
  const n = unsent.length;
  const what = unsent.every((c) => c.kind === "tick") ? "tick" : "change";
  return (
    <div aria-live="polite">
      {n > 0 ? (
        <p className="small fixed inset-x-0 bottom-(--tabs) mx-auto max-w-[430px] bg-ground py-2 text-center">
          No signal. {n} {n === 1 ? what : `${what}s`} waiting.
        </p>
      ) : null}
    </div>
  );
}
