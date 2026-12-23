/**
 * The database functions answer with one word. These words mean that the wish was carried out, now or by an earlier tap.
 * Every other word means that nothing was written, because the meal is no longer what the phone showed.
 */
const DONE = new Set([
  "saved",
  "replaced",
  "confirmed",
  "recorded",
  "created",
  "planned",
  "already",
  "already_set_up",
]);
const MESSAGES: Record<string, string> = {
  changed_by_someone_else: "This meal was just changed on the other phone.",
  cancelled: "This meal was canceled on the other phone.",
  already_eaten: "Someone already recorded this meal.",
  person_is_away: "This person is marked as eating out.",
  not_found: "This meal is no longer planned.",
  not_a_member: "This account isn't set up yet.",
};

/** Nothing was written. Show the message and fetch again. Never retried. */
export class NotWritten extends Error {
  constructor(readonly outcome: string) {
    super(MESSAGES[outcome] ?? "Not saved. Try again.");
    this.name = "NotWritten";
  }
}

/** Throws NotWritten unless the word means "done". Pass "cancelled" for the two cancel functions and "still_eaten" for undo. */
export function checkOutcome(outcome: string, ...alsoDone: string[]): string {
  if (DONE.has(outcome) || alsoDone.includes(outcome)) return outcome;
  throw new NotWritten(outcome);
}

/** What to tell the person about any failed write. */
export const failureText = (error: Error): string =>
  error instanceof NotWritten ? error.message : "Not saved. Try again.";
