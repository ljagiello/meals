import { z } from "zod";
import { parseMeal } from "@/features/imports/ai/parse-meal";
import { readBody } from "@/features/imports/request-body";
import { samplesOn } from "@/features/imports/samples-on";
import { theWorld } from "@/features/imports/world";
import { getMember } from "@/lib/auth";

export const maxDuration = 60;

const Body = z.object({ text: z.string().trim().min(1).max(300) });

/** The foods in a typed meal. No numbers: the phone looks those up. */
export async function POST(request: Request) {
  const member = await getMember();
  if (!member) return new Response(null, { status: 401 });
  const body = await readBody(request, Body);
  if (!body) return new Response(null, { status: 400 });
  const read = await parseMeal(body.text, {
    ai: theWorld().ai("meal-words"),
    deadline: Date.now() + 50_000,
  });
  return Response.json(
    read.ok
      ? { ok: true, foods: read.value.items, isSample: samplesOn() }
      : { ok: false, code: read.code },
  );
}
