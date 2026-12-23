import { z } from "zod";
import { readBody } from "@/features/imports/request-body";
import { theWorld } from "@/features/imports/world";
import { getMember } from "@/lib/auth";

export const maxDuration = 60;

const Body = z.object({ q: z.string().trim().min(1).max(200) });

/** Recipes on the web for the typed words. Only after a tap on "Search": the words leave the app here. */
export async function POST(request: Request) {
  const member = await getMember();
  if (!member) return new Response(null, { status: 401 });
  const body = await readBody(request, Body);
  if (!body) return new Response(null, { status: 400 });
  return Response.json(await theWorld().searchWeb(body.q));
}
