import type { Change, ShopLine, Shopping } from "@/domain/shopping";
import type { IsoDate } from "@/lib/dates";
import { createClient } from "@/lib/supabase/client";
import type { Database, Json } from "@/lib/supabase/database.types";

/** The database said no, so sending it again cannot help. Everything else is a matter of signal and is sent again. */
export class Refused extends Error {
  constructor(readonly code: string) {
    super(`Refused: ${code}`);
    this.name = "Refused";
  }
}
/** In a shop a request can hang for minutes. Ten seconds, then the next try. */
const patience = () => AbortSignal.timeout(10_000);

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
  | "is_needed";
const COLUMNS =
  "id, product_id, label, aisle, location, store_id, source, state, need_g, bought_g, before_g, pack_g, piece_g, density_g_per_ml, note, checked_at, checked_by, is_needed" as const;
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
});

/** The open list with its lines, and who was last in which shop. The query repeats a failed read; twice over, the page would stay blank for half a minute. */
export async function fetchShopping(): Promise<Shopping> {
  const supabase = createClient();
  const signal = patience();
  const [lists, lines, visits] = await Promise.all([
    supabase
      .from("shopping_lists")
      .select("id, dates, created_at")
      .is("closed_at", null)
      .retry(false)
      .abortSignal(signal),
    supabase
      .from("shopping_lines")
      .select(`${COLUMNS}, list_id`)
      .is("closed_at", null)
      .retry(false)
      .abortSignal(signal),
    supabase
      .from("shopping_visits")
      .select("user_id, store_id, seen_at")
      .retry(false)
      .abortSignal(signal),
  ]);
  const list = answerOf(lists)?.[0];
  return {
    list: list
      ? { id: list.id, dates: list.dates, createdAt: list.created_at }
      : null,
    lines: (answerOf(lines) ?? [])
      .filter((row) => row.list_id === list?.id) // the list may be finished between the two answers
      .map(toLine),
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
      .retry(false)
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

/** What the kitchen held before an answer, by the id of that change. */
const stockBefore = new Map<string, Json>();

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
          })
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
    case "answer": {
      const before = answerOf(
        await supabase
          .rpc("answer_check", {
            p_item_id: change.item,
            p_enough: change.enough,
          })
          .abortSignal(signal),
      );
      if (before) stockBefore.set(change.id, before);
      return null;
    }
    case "takeBack": {
      const before = stockBefore.get(change.answer);
      if (before === undefined) throw new Refused("P0002");
      answerOf(
        await supabase.rpc("undo_answer", { p: before }).abortSignal(signal),
      );
      return null;
    }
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
