import { z } from "zod";
import { getMember } from "@/lib/auth";

const Params = z.object({ id: z.uuid(), size: z.enum(["full", "thumb"]) });

/** A photo of an import that is not saved yet. It is deleted soon, so nothing keeps a copy. */
export async function GET(
  _request: Request,
  ctx: { params: Promise<{ id: string; size: string }> },
) {
  const member = await getMember();
  if (!member) return new Response(null, { status: 401 });
  const params = Params.safeParse(await ctx.params);
  if (!params.success) return new Response(null, { status: 404 });
  const { id, size } = params.data;
  const { data } = await member.supabase.storage
    .from("imports")
    .download(`${id}/${size}.jpg`);
  if (!data) return new Response(null, { status: 404 });
  return new Response(data, {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
