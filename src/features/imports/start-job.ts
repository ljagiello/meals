import "server-only";
import { after } from "next/server";
import type { getMember } from "@/lib/auth";
import { tokenForJob } from "@/lib/auth";
import { createJobClient } from "@/lib/supabase/job";
import { claimImport, runImport } from "./run-import";

type Member = NonNullable<Awaited<ReturnType<typeof getMember>>>;

/** Claims the import and reads it after the answer is sent. 202 also when somebody else is on it already: the phone only has to wait. */
export async function startJob(id: string, member: Member): Promise<Response> {
  // Before the answer: afterwards a renewed session could not be written to the cookies any more.
  const token = await tokenForJob();
  if (!token) return new Response(null, { status: 401 });
  const claim = await claimImport(id, member.supabase);
  if (claim) after(() => runImport(claim, createJobClient(token)));
  return Response.json({ id }, { status: 202 });
}
