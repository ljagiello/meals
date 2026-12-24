import { type MealUse, mealsFor } from "@/domain/needs";
import {
  type Change,
  ForMeal,
  type ShopLine,
  type Shopping,
} from "@/domain/shopping";
import type { IsoDate } from "@/lib/dates";
import { createClient } from "@/lib/supabase/client";
import type { Database } from "@/lib/supabase/database.types";

/** The database said no, so sending it again cannot help. Everything else is a matter of signal and is sent again. */
export class Refused extends Error {
  constructor(readonly code: string) {
    super(`Refused: ${code}`);
    this.name = "Refused";
  }
}
/** In a shop a request can hang for minutes. Ten seconds, then the next try. */
const patience = () => AbortSignal.timeout(10_000);

const orAbort = <T>(answer: Promise<T>, signal: AbortSignal): Promise<T> =>
  Promise.race([
    answer,
    new Promise<never>((_, stop) => {
      signal.addEventListener("abort", () => stop(signal.reason));
    }),
  ]);

type Answer<T> = {
  data: T;
  error: { code: string; message: string } | null;
  status: number;
};
/** The data, or an error of the right kind. Codes: raised by our functions (P0), bad data (22, 23), not allowed (42). */
export function answerOf<T>({ data, error, status }: Answer<T>): T {
  if (!error) return data;
  const no =
    /^(P0|22|23|42)\w{3}$/.test(error.code) ||
    (status >= 400 && status < 500 && ![401, 408, 429].includes(status));
  throw no ? new Refused(error.code) : new Error(error.message);
}

type LineRow = Database["public"]["Views"]["shopping_lines"]["Row"];
type Column =
  | "id"
  | "product_id"
  | "label"
  | "aisle"
  | "location"
  | "store_id"
  | "source"
  | "state"
  | "need_g"
  | "bought_g"
  | "before_g"
  | "pack_g"
  | "piece_g"
  | "density_g_per_ml"
  | "note"
  | "checked_at"
  | "checked_by"
  | "is_needed"
  | "amount_open";
const COLUMNS =
  "id, product_id, label, aisle, location, store_id, source, state, need_g, bought_g, before_g, pack_g, piece_g, density_g_per_ml, note, checked_at, checked_by, is_needed, amount_open" as const;
const toLine = (row: Pick<LineRow, Column>): ShopLine => ({
  id: row.id,
  productId: row.product_id,
  label: row.label,
  aisle: row.aisle,
  location: row.location,
  storeId: row.store_id,
  source:
    row.source === "manual" || row.source === "staple" ? row.source : "plan",
  state: row.state === "check" ? "check" : "buy",
  needG: row.need_g,
  boughtG: row.bought_g,
  beforeG: row.before_g,
  packG: row.pack_g,
  pieceG: row.piece_g,
  densityGPerMl: row.density_g_per_ml,
  note: row.note,
  checkedAt: row.checked_at,
  checkedBy: row.checked_by,
  isNeeded: row.is_needed ?? true,
  amountOpen: row.amount_open ?? false,
});

/**
 * An item and what is at home of it, read in one statement: a tick of the other phone changes both, and between two requests the item would
 * for a moment be for other meals.
 */
const STOCK =
  "products!shopping_items_product_id_fkey(is_staple, stock_amounts(est_g, low_g, high_g, is_low, is_stale))" as const;

/** The open list with its lines and what they are for, and who was last in which shop. */
export async function fetchShopping(
  plannedUses: Promise<MealUse[]>,
): Promise<Shopping> {
  const supabase = createClient();
  const signal = patience();
  const [uses, lists, lines, visits] = await Promise.all([
    orAbort(plannedUses, signal),
    supabase
      .from("shopping_lists")
      .select("id, dates, created_at")
      .is("closed_at", null)
      .abortSignal(signal),
    supabase
      .from("shopping_lines")
      .select(`${COLUMNS}, list_id, ${STOCK}`)
      .is("closed_at", null)
      .abortSignal(signal),
    supabase
      .from("shopping_visits")
      .select("user_id, store_id, seen_at")
      .abortSignal(signal),
  ]);
  const list = answerOf(lists)?.[0];
  return {
    list: list
      ? { id: list.id, dates: list.dates, createdAt: list.created_at }
      : null,
    lines: (answerOf(lines) ?? [])
      .filter((row) => row.list_id === list?.id) // the list may be finished between the two answers
      .map(({ products: food, product_id, ...row }) => {
        const line = toLine({ ...row, product_id });
        const stock = (food?.stock_amounts ?? []).map((there) => ({
          productId: product_id ?? "",
          estG: there.est_g,
          lowG: there.low_g ?? 0,
          highG: there.high_g,
          isLow: there.is_low ?? false,
          isStale: there.is_stale ?? false,
        }));
        return {
          ...line,
          isStaple: food?.is_staple ?? false,
          meals: ForMeal.array().parse(
            mealsFor(line, list?.dates ?? [], uses, stock),
          ),
        };
      }),
    visits: (answerOf(visits) ?? []).map((v) => ({
      userId: v.user_id,
      storeId: v.store_id,
      at: v.seen_at,
    })),
  };
}

export type PlannedDay = { date: IsoDate; dish: string };
/** Every day from today on that has a meal, with its dinner. */
export async function fetchPlannedDays(today: IsoDate): Promise<PlannedDay[]> {
  const meals = answerOf(
    await createClient()
      .from("planned_meals")
      .select("date, slot, title, recipes(short_title)")
      .gte("date", today)
      .neq("status", "cancelled")
      .order("date")
      .abortSignal(patience()),
  );
  const order = ["dinner", "lunch", "breakfast"];
  const byDate = Map.groupBy(meals ?? [], (meal) => meal.date);
  return [...byDate].map(([date, day]) => {
    const [meal] = day.toSorted(
      (a, b) => order.indexOf(a.slot) - order.indexOf(b.slot),
    );
    return { date, dish: meal?.recipes?.short_title ?? meal?.title ?? "" };
  });
}

/** Sends one change. Every one of them may be sent twice. Returns the line that stands for a new one: another one if it was on the list already. */
export async function send(change: Change): Promise<string | null> {
  const supabase = createClient();
  // Without a session the request would go out as a stranger and be refused for good.
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error("No session yet");
  const signal = patience();
  switch (change.kind) {
    case "tick":
      answerOf(
        await supabase
          .rpc("check_item", {
            p_item_id: change.item,
            p_checked: change.checked,
            p_bought_g: change.boughtG,
            p_store_id: change.storeId ?? undefined,
            p_at: change.at,
          })
          .abortSignal(signal),
      );
      return null;
    case "freeze":
      answerOf(
        await supabase
          .rpc("freeze_item", {
            p_item_id: change.item,
            p_freeze_g: change.grams,
            p_id: change.id,
          })
          .abortSignal(signal),
      );
      return null;
    case "unfreeze":
      answerOf(
        await supabase
          .rpc("undo_answer", { p_id: change.freeze })
          .abortSignal(signal),
      );
      return null;
    case "move":
      answerOf(
        await supabase
          .rpc("move_item", {
            p_item_id: change.item,
            p_store_id: change.storeId,
          })
          .abortSignal(signal),
      );
      return null;
    // The database keeps what the kitchen held before an answer or a freeze, by the id of the change.
    case "answer":
      answerOf(
        await supabase
          .rpc("answer_check", {
            p_item_id: change.item,
            p_enough: change.enough,
            p_id: change.id,
          })
          .abortSignal(signal),
      );
      return null;
    case "takeBack":
      answerOf(
        await supabase
          .rpc("undo_answer", { p_id: change.answer })
          .abortSignal(signal),
      );
      return null;
    case "add":
      return answerOf(
        await supabase
          .rpc("add_shopping_item", {
            p_id: change.item,
            p_label: change.label,
            p_note: change.note ?? undefined,
            p_aisle: change.aisle,
            p_store_id: change.storeId ?? undefined,
          })
          .abortSignal(signal),
      );
    case "remove":
      answerOf(
        await supabase
          .rpc("remove_shopping_item", { p_item_id: change.item })
          .abortSignal(signal),
      );
      return null;
    case "days":
      answerOf(
        await supabase
          .rpc("create_shopping_list", { p_dates: change.dates })
          .abortSignal(signal),
      );
      return null;
    case "finish":
      answerOf(
        await supabase
          .rpc("close_shopping_list", { p_list_id: change.list })
          .abortSignal(signal),
      );
      return null;
    case "reopen":
      answerOf(
        await supabase
          .rpc("reopen_shopping_list", { p_list_id: change.list.id })
          .abortSignal(signal),
      );
      return null;
  }
}
