"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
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
import { useSheet } from "@/features/kitchen/use-sheet";
import { ChangeMealSheet, type MealAt } from "@/features/meals/change-meal";
import {
  useLiveMeals,
  usePlanning,
  useSituation,
} from "@/features/meals/use-meals";
import { NotLoaded } from "@/features/recipes/not-loaded";
import { useRecipeList } from "@/features/recipes/use-recipe-list";
import { addDays } from "@/lib/dates";
import { useHousehold } from "@/lib/household";
import { AddField } from "@/ui/field";
import { Columns, Heading, Page } from "@/ui/page";
import { CheckRow, Row } from "@/ui/row";
import { useToast } from "@/ui/toast";
import { DaysSheet } from "./days-sheet";
import { LineSheet } from "./line-sheet";
import { MissingSheet } from "./missing-sheet";
import { useLastAdded } from "./use-last-added";
import { usePlannedDays, useShopping } from "./use-shopping";
import { useSingleTaps } from "./use-single-taps";
import { dayName, whatForText } from "./what-for";

/** The time, for who is in which shop, which ends after two hours. Null until the page runs on the phone. */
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

/**
 * The remark beside a name. It has its room from the start, also while there is nothing to say: if it took it from the name only after
 * a tick, a long name would go on in a second line and move the rows below under the finger. It floats beside the name only, so that the
 * line below has the whole width. In the narrower columns of a laptop it stands below the check, where it takes nothing from the name.
 */
const Remark = ({ children }: { children: ReactNode }) => (
  <span className="note float-right ml-(--gap) w-14 truncate text-right wide:absolute wide:top-[37px] wide:right-0">
    {children || "\u00a0"}
  </span>
);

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
  /** What was still to buy in a shop when somebody tapped "Something not there?": a tick of the other phone moves no row there. */
  const missing = useSheet<string[]>();
  const changing = useSheet<MealAt>();
  // So that the sheet with another dish has its dishes, and what is at home, when it opens.
  useLiveMeals();
  useSituation();
  usePlanning(today);
  useRecipeList();
  const { setAdded, refOf } = useLastAdded();
  /** The item that was asked about last: freeze the rest? */
  const asked = useRef<string>(null);
  useSingleTaps();

  if (!shopping)
    return (
      <Page tabs wide>
        {isLost ? <NotLoaded retry={retry} /> : null}
      </Page>
    );
  const { list, lines } = shopping;
  if (!list)
    return (
      <Page tabs wide>
        <div className="pt-11 pl-axis wide:pt-0">
          <h1>No shopping list</h1>
          <button
            type="button"
            className="main mt-[18px]"
            disabled={!planned.data || unsent.length > 0}
            onClick={() =>
              change({
                kind: "days",
                dates: planned.data?.map(({ date }) => date) ?? [],
              })
            }
          >
            Make a list
          </button>
        </div>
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
    // No message, and none from before that could cover it: the item comes into view, and "Edit" takes it away again.
    toast(null);
    setAdded(item);
    change({
      kind: "add",
      item,
      label,
      note,
      aisle,
      likelyStoreId: likelyShop(aisle, lines, stores),
      storeId: null,
    });
  };
  const name = (line: ShopLine) => (
    <span ref={refOf(line.id)}>{nameText(line)}</span>
  );
  const tap = (line: ShopLine, storeId: string | null) => {
    const { id: item, label } = line;
    if (lineView(line) === "done") {
      const boughtG = line.beforeG;
      change({ kind: "tick", item, label, checked: false, boughtG, storeId });
      if (asked.current === item) toast(null); // nothing was bought, so there is no rest
      return;
    }
    const boughtG = tickTotal(line);
    change({ kind: "tick", item, label, checked: true, boughtG, storeId });
    const grams = restToFreeze(line);
    asked.current = grams > 0 ? item : null;
    if (grams > 0)
      toast({
        text: `${label}: freeze the rest?`,
        action: {
          label: "Freeze",
          run: () => {
            const freeze = change({ kind: "freeze", item, label, grams });
            toast({
              text: `${label}: in the freezer`,
              undo: () => change({ kind: "unfreeze", item, label, freeze }),
            });
          },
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
    <Page tabs wide>
      <div className="pt-5 wide:max-w-(--column) wide:pt-0">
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
      <Columns>
        {shops.map(({ shop, lines: inShop }) => {
          const here = shop
            ? whoIsHere(shopping, shop.id, userId, now ?? 0)
                .map((id) => nameOf(id, eaters))
                .filter((name) => name !== null)
            : [];
          return (
            <section className="section list" key={shop?.id ?? "none"}>
              <Heading note={here.join(" and ")}>
                {shop?.name ?? "Any shop"}
              </Heading>
              {inShop.map((line) =>
                edit ? (
                  <Row
                    key={line.id}
                    left={amountText(line)}
                    under={whatForText(line, today)}
                    action="Move"
                    onClick={() => setLineId(line.id)}
                  >
                    {name(line)}
                  </Row>
                ) : (
                  <CheckRow
                    key={line.id}
                    left={amountText(line)}
                    under={whatForText(line, today)}
                    checked={lineView(line) === "done"}
                    onToggle={() => tap(line, shop?.id ?? null)}
                  >
                    <Remark>
                      {isUnsent(line)
                        ? "not sent"
                        : lineView(line) === "open_more"
                          ? "more"
                          : isAtLeast(line)
                            ? "or more"
                            : line.checkedBy !== userId &&
                              nameOf(line.checkedBy, eaters)}
                    </Remark>
                    {name(line)}
                  </CheckRow>
                ),
              )}
              <button
                type="button"
                className="link ml-axis"
                onClick={() =>
                  missing.show(
                    inShop
                      .filter((line) => lineView(line) !== "done")
                      .map(({ id }) => id),
                  )
                }
              >
                Something not there?
              </button>
            </section>
          );
        })}
        {maybe.length > 0 ? (
          <section className="section">
            <Heading>Maybe at home</Heading>
            {maybe.map((line) => (
              <Row
                key={line.id}
                left={amountText(line)}
                under={whatForText(line, today)}
                note={isAtLeast(line) && "or more"}
                action={edit ? "Move" : "Buy"}
                onClick={() =>
                  edit ? setLineId(line.id) : answer(line, false)
                }
              >
                {name(line)}
              </Row>
            ))}
          </section>
        ) : null}
        {notNeeded.length > 0 ? (
          <section className="section">
            <Heading>Bought, not needed now</Heading>
            {notNeeded.map((line) => (
              <Row key={line.id} left={amountText(line)}>
                {name(line)}
              </Row>
            ))}
          </section>
        ) : null}
      </Columns>
      {lines.length === 0 ? <Row>Nothing to buy</Row> : null}
      <section className="section">
        <Row left="For" onClick={() => setDaysOpen(true)}>
          {daysText(upcoming, dayName) || "No days"}
        </Row>
        <button type="button" className="link ml-axis" onClick={finish}>
          Finish this list
        </button>
      </section>
      <Waiting unsent={unsent} />

      <MissingSheet
        open={missing.open}
        onClose={missing.close}
        lines={shops
          .flatMap((shop) => shop.lines)
          .filter(({ id }) => missing.about?.includes(id))}
        onChoose={(line) => {
          missing.close();
          setLineId(line.id);
        }}
      />
      {chosenLine ? (
        <LineSheet
          line={chosenLine}
          open
          onClose={() => setLineId(null)}
          onMeal={(meal) => {
            setLineId(null);
            changing.show(meal);
          }}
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
      <ChangeMealSheet
        at={changing.open ? changing.about : null}
        onClose={changing.close}
      />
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

/** Stands in the empty space at the top, so it moves no row, and no message covers it: those come at the bottom. */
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
        <div className="fixed inset-x-0 top-0 mx-auto max-w-(--column) bg-ground wide:top-(--tabs) wide:max-w-(--page) px-(--side) pt-[env(safe-area-inset-top)] pb-0.5">
          <p className="small pl-axis">
            No signal. {n} {n === 1 ? what : `${what}s`} waiting.
          </p>
        </div>
      ) : null}
    </div>
  );
}
