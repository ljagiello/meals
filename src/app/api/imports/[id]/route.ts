import { z } from "zod";
import { startJob } from "@/features/imports/start-job";
import { getMember } from "@/lib/auth";

export const maxDuration = 300;

/** Reads the same photos, page or text once more. */
export async function POST(
  _request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const member = await getMember();
  if (!member) return new Response(null, { status: 401 });
  const id = z.uuid().safeParse((await ctx.params).id);
  if (!id.success) return new Response(null, { status: 404 });
  return startJob(id.data, member);
}
