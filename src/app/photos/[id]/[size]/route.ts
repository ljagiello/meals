import { getMember } from "@/lib/auth";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export async function GET(
  _request: Request,
  ctx: { params: Promise<{ id: string; size: string }> },
) {
  const { id, size } = await ctx.params;
  if (!UUID.test(id) || (size !== "full" && size !== "thumb"))
    return new Response(null, { status: 404 });
  const member = await getMember();
  if (!member) return new Response(null, { status: 401 });
  const { data } = await member.supabase.storage
    .from("recipe-photos")
    .download(`${id}/${size}.jpg`);
  if (!data) return new Response(null, { status: 404 });
  return new Response(data, {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "private, max-age=31536000, immutable", // path never changes content
      "X-Content-Type-Options": "nosniff",
    },
  });
}
