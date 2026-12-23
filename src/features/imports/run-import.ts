import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cleanJson } from "../../domain/clean-text.ts";
import type { Database } from "../../lib/supabase/database.types.ts";
import { homeFrom } from "./load-home.ts";
import type { ImportErrorCode } from "./messages.ts";
import { type ImportRow, readImport } from "./read-import.ts";
import { StoredDraft } from "./stored-draft.ts";
import { theWorld, type World } from "./world.ts";

type Db = SupabaseClient<Database>;

/** The route allows 300 s. The rest is for saving. */
const WORK_MS = 280_000;
/** After this long nobody works on it any more, and it may be started again. */
const LOST_MS = 6 * 60_000;
/** Changes when prompts or schemas change, to tell old drafts from new ones. */
const PROMPT_VERSION = "1";

const COLUMNS =
  "id, kind, source_type, source_url, source_text, photo_ids, product_id, high_protein, started_at";
type Claim = ImportRow & { started_at: string | null };

/**
 * Takes the import for this request. One statement decides, so two taps, two phones or a repeated request start one job.
 * null = somebody else works on it, or it is done.
 */
export async function claimImport(id: string, db: Db): Promise<Claim | null> {
  const lost = new Date(Date.now() - LOST_MS).toISOString();
  const { data, error } = await db
    .from("imports")
    .update({
      status: "running",
      started_at: new Date().toISOString(),
      error_code: null,
    })
    .eq("id", id)
    .or(
      `status.in.(uploaded,failed),and(status.eq.running,started_at.lt.${lost})`,
    )
    .select(COLUMNS)
    .maybeSingle();
  if (error) throw error;
  return data;
}

/** The page that has to be opened. Pasted text keeps the link of its page, but nobody opens it. */
const pageOf = ({ source_type, source_url }: ImportRow) =>
  source_type === "link" || source_type === "search" ? source_url : null;

/** Never throws: it runs after the answer is sent, so the row is the only place where a problem can be told. */
export async function runImport(
  claim: Claim,
  db: Db,
  world: World = theWorld(pageOf(claim)),
): Promise<void> {
  let result: Awaited<ReturnType<typeof readImport>>;
  try {
    result = await readImport(claim, homeFrom(db), world, Date.now() + WORK_MS);
  } catch (error) {
    // Only the kind of error: its text can hold what was read.
    console.error(
      `Import failed: ${error instanceof Error ? error.name : "error"}`,
    );
    result = { ok: false, code: "unknown" satisfies ImportErrorCode };
  }
  const store = async (
    row: Database["public"]["Tables"]["imports"]["Update"],
  ) => {
    try {
      const { error } = await db
        .from("imports")
        .update(row)
        // Thrown away or started again in the meantime: this result is no longer wanted.
        .match({
          id: claim.id,
          status: "running",
          started_at: claim.started_at,
        });
      if (error) console.error(`Import not stored: ${error.code}`);
      return !error;
    } catch (error) {
      console.error(
        `Import not stored: ${error instanceof Error ? error.name : "error"}`,
      );
      return false;
    }
  };
  if (!result.ok) {
    await store({ status: "failed", error_code: result.code });
    return;
  }
  // The phone reads the draft with the same schema. One that it could not open must not be called ready.
  const draft = StoredDraft.safeParse(cleanJson(JSON.stringify(result.draft)));
  if (!draft.success)
    console.error(
      `Import not readable: ${draft.error.issues[0]?.path.join(".")}`,
    );
  const isStored =
    draft.success &&
    (await store({
      status: "ready",
      draft: draft.data,
      model: result.used?.modelId ?? null,
      prompt_version: PROMPT_VERSION,
      input_tokens: result.used?.inputTokens ?? null,
      output_tokens: result.used?.outputTokens ?? null,
    }));
  // Otherwise the phone waits for six minutes, and then the same reading is paid once more.
  if (!isStored)
    await store({
      status: "failed",
      error_code: (draft.success
        ? "unknown"
        : "bad_output") satisfies ImportErrorCode,
    });
}
