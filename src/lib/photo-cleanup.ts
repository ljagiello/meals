import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

/** Deletes every import photo that is due. Call right after a discard and after a fridge review is saved. */
export async function removeDuePhotos(
  supabase: SupabaseClient<Database>,
): Promise<number> {
  const { data, error } = await supabase.rpc("photos_to_delete");
  if (error) throw error;
  const names = (data as { name: string }[]).map((row) => row.name);
  if (names.length > 0) {
    const { error: removeError } = await supabase.storage
      .from("imports")
      .remove(names);
    if (removeError) throw removeError;
  }
  const { error: markError } = await supabase.rpc("mark_photos_deleted"); // only imports whose files are gone
  if (markError) throw markError;
  return names.length;
}

/** Runs at most once a day for the household. The database decides which phone does it. */
export async function dailyPhotoCleanup(
  supabase: SupabaseClient<Database>,
): Promise<void> {
  const { data: isMine, error } = await supabase.rpc("claim_photo_cleanup");
  if (error) throw error;
  if (isMine) await removeDuePhotos(supabase);
}
