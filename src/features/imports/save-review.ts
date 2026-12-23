import { SaveImportInput } from "@/domain/drafts";
import { importJson } from "@/domain/rpc";
import { removeDuePhotos } from "@/lib/photo-cleanup";
import { createClient } from "@/lib/supabase/client";

/** The files go at once. If that fails, the daily clean-up takes them. */
const cleanUp = (supabase: ReturnType<typeof createClient>) =>
  removeDuePhotos(supabase).catch(() =>
    console.warn("Photos were not deleted; it runs again later"),
  );

export const SAVED_BEFORE = "This was saved on the other phone already.";

/**
 * Everything a review contains, in one transaction. Photos of food at home are deleted right after.
 * false = it was saved before, on the other phone or by an earlier tap, and nothing was written now.
 */
export async function saveReview(
  importId: string,
  input: SaveImportInput,
): Promise<boolean> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("save_import", {
    p_import_id: importId,
    p: importJson(SaveImportInput.parse(input)),
  });
  if (error) throw error;
  await cleanUp(supabase);
  return data;
}

export const NOT_THROWN_AWAY = "Not thrown away. Try again.";
/** When something else took the place of a failed import, and that one could not be thrown away. */
export const STILL_LISTED = "The one that failed is still in the list.";

/** Drops the draft and deletes its photos at once. A saved import stays. */
export async function discardImport(importId: string) {
  const supabase = createClient();
  const { error } = await supabase
    .from("imports")
    .update({ status: "discarded", draft: null, source_text: null })
    .eq("id", importId)
    .neq("status", "saved");
  if (error) throw error;
  await cleanUp(supabase);
}
