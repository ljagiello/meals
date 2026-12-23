// One person's food record: a copy to keep, and deleting it.
import type { IsoDate } from "@/lib/dates";
import type { createClient } from "@/lib/supabase/client";

type Client = ReturnType<typeof createClient>;

/** Past meals leave the stock first: once the record is gone, nobody seems to have eaten them. */
const settle = (supabase: Client) =>
  supabase.rpc("settle_past_meals").throwOnError();

/** Everything the app knows about one person, as a file. It stays on this phone: nothing is sent anywhere. */
export async function historyFile(
  supabase: Client,
  person: { id: string; name: string },
  today: IsoDate,
): Promise<File> {
  await settle(supabase);
  const { data } = await supabase
    .rpc("export_eater", { p_eater: person.id })
    .throwOnError();
  if (data === null) throw new Error("This person is not here any more");
  return new File(
    [JSON.stringify(data, null, 2)],
    `Food history ${person.name} ${today}.json`,
    { type: "application/json" },
  );
}

export function download(file: File) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000); // Safari reads the file after the click
}

/** Everything before today. Today, the coming days and the settings stay. */
export async function deleteHistory(
  supabase: Client,
  eaterId: string,
  today: IsoDate,
) {
  await settle(supabase);
  await supabase
    .rpc("delete_eater_history", { p_eater: eaterId, p_before: today })
    .throwOnError();
}
