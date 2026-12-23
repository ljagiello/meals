import { SaveImportInput } from "@/domain/drafts";
import { importJson } from "@/domain/rpc";
import { removeDuePhotos } from "@/lib/photo-cleanup";
import { createClient } from "@/lib/supabase/client";

/** The files go at once. If that fails, the daily clean-up takes them. */
const cleanUp = (supabase: ReturnType<typeof createClient>) =>
  removeDuePhotos(supabase).catch(() =>
    console.warn("Photos were not deleted; it runs again later"),
  );

/** Everything a review contains, in one transaction. A second tap saves nothing again. Photos of food at home are deleted right after. */
export async function saveReview(importId: string, input: SaveImportInput) {
  const supabase = createClient();
  const { error } = await supabase.rpc("save_import", {
    p_import_id: importId,
    p: importJson(SaveImportInput.parse(input)),
  });
  if (error) throw error;
  await cleanUp(supabase);
}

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
