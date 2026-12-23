// Is "Allow public access" off? Opens a public channel the way a stranger would, signed out, and says how the project answers.
//   node docs/setup/live-updates.mjs https://<ref>.supabase.co <publishable key>
// It changes nothing and reads no data.
import { createClient } from "@supabase/supabase-js";

const [url, key] = process.argv.slice(2);
if (!url || !key?.startsWith("sb_publishable_")) {
  console.error(
    "Usage: node docs/setup/live-updates.mjs https://<ref>.supabase.co <publishable key>",
  );
  process.exit(2);
}

const stranger = createClient(url, key, { auth: { persistSession: false } });
const answer = await new Promise((done) => {
  setTimeout(() => done("no answer in 15 seconds"), 15_000);
  stranger.channel("check").subscribe((status, error) => {
    done(error ? error.message : status);
  });
});

if (answer.includes("PrivateOnly")) {
  console.log("PASS: strangers are refused.");
  process.exit(0);
}
console.log(
  answer === "SUBSCRIBED"
    ? 'FAIL: a stranger can open a channel. "Allow public access" is still on.'
    : `NOT CLEAR: ${answer}. Check the address and the key, then run it again.`,
);
process.exit(1);
