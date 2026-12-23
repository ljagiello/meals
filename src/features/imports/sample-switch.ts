// Fixed sample answers instead of AI, for the local stack only. Pure, so that a test can prove when it is off.

/** The address of `supabase start`. A deployed app has another one built in, and there this can never be true. */
const LOCAL_SUPABASE = "http://127.0.0.1:54321";

export const samplesAreOn = (
  env: { MEALS_SAMPLE_AI?: string | undefined; VERCEL?: string | undefined },
  supabaseUrl: string,
): boolean =>
  env.MEALS_SAMPLE_AI === "1" &&
  supabaseUrl === LOCAL_SUPABASE &&
  env.VERCEL === undefined;
