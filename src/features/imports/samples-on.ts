// The one place on the server that reads the switch for sample answers.
import "server-only";
import { supabaseUrl } from "../../lib/env.ts";
import { samplesAreOn } from "./sample-switch.ts";

/** Pages pass the answer down as a prop: the browser knows nothing of the switch. */
export function samplesOn(): boolean {
  const { MEALS_SAMPLE_AI, VERCEL } = process.env;
  return samplesAreOn({ MEALS_SAMPLE_AI, VERCEL }, supabaseUrl);
}
