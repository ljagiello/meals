import { NewImport } from "@/features/imports/new-import";
import { readBody } from "@/features/imports/request-body";
import { startJob } from "@/features/imports/start-job";
import { getMember } from "@/lib/auth";

export const maxDuration = 300;

/** Starts an import. 202 = being read, 200 = this page is saved as a recipe already. */
export async function POST(request: Request) {
  const member = await getMember();
  if (!member) return new Response(null, { status: 401 });
  const body = await readBody(request, NewImport);
  if (!body) return new Response(null, { status: 400 });

  if (body.from === "link" || body.from === "search") {
    const { data, error } = await member.supabase.rpc("find_recipe_by_url", {
      p_url: body.url,
    });
    if (error) throw error;
    const known = data[0];
    if (known) return Response.json(known);
  }
  const { error } = await member.supabase.from("imports").upsert(
    {
      id: body.id,
      kind: body.from === "photo" ? body.kind : "recipe",
      source_type: body.from,
      photo_ids: body.from === "photo" ? body.photoIds : [],
      product_id: body.from === "photo" ? body.productId : null,
      source_url: "url" in body ? body.url : null,
      source_text: "text" in body ? body.text : null,
      high_protein: body.from === "ai" && body.highProtein,
    },
    { onConflict: "id", ignoreDuplicates: true }, // the same request again
  );
  if (error) {
    // For example a food that was deleted on the other phone.
    if (error.code?.startsWith("23"))
      return new Response(null, { status: 400 });
    throw error;
  }
  return startJob(body.id, member);
}
