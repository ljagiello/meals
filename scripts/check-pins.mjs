// Reports pinned versions that Dependabot cannot update. Changes nothing.
// Not checked here: Postgres (supabase/config.jsonc and the dashboard).
import { readFileSync } from "node:fs";
import { MODELS } from "../src/features/imports/ai/models.ts";

async function get(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.json();
}

// Same 3-day wait as in dependabot.yml.
const settled = (date) => Date.now() - Date.parse(date) >= 3 * 86_400_000;
const byVersion = (a, b) => a.localeCompare(b, "en", { numeric: true });

const [pnpm, nodeReleases, gateway, pglite] = await Promise.all([
  get("https://registry.npmjs.org/pnpm"),
  get("https://nodejs.org/dist/index.json"),
  get("https://ai-gateway.vercel.sh/v1/models"),
  get("https://registry.npmjs.org/@electric-sql/pglite"),
]);
const { packageManager, devDependencies } = JSON.parse(
  readFileSync("package.json", "utf8"),
);
const pinnedPnpm = packageManager.slice("pnpm@".length);
const lockfile = readFileSync("pnpm-lock.yaml", "utf8");
const node = lockfile.match(/^ {2}node@runtime:([\d.]+):/m)?.[1];
const newestPnpm = Object.keys(pnpm.time)
  .filter((v) => /^\d+\.\d+\.\d+$/.test(v) && settled(pnpm.time[v]))
  .sort(byVersion)
  .at(-1);
const newestLts = nodeReleases
  .find((r) => r.lts && settled(r.date))
  .version.slice(1);
const behind = (pinned, newest) => byVersion(pinned, newest) < 0;
const offered = new Map(gateway.data.map((m) => [m.id, m.pricing]));
// Input and output, USD per million tokens. Change them together with the cost estimate.
const prices = {
  "anthropic/claude-sonnet-5.6": [2, 10],
  "openai/gpt-6.2-sol": [2, 10],
  "openai/gpt-6-luna": [0.1, 0.5],
};

const problems = [];
if (behind(pinnedPnpm, newestPnpm))
  problems.push(`${packageManager}: run "pnpm self-update" (${newestPnpm})`);
if (behind(node, newestLts))
  problems.push(`node ${node}: run "pnpm update node" (${newestLts})`);
// Dependabot skips a package under another name. 0.3 is the last PGlite with Postgres 17.
const pinned17 = devDependencies.pglite17.split("@").at(-1);
const newest17 = Object.keys(pglite.time)
  .filter((v) => /^0\.3\.\d+$/.test(v) && settled(pglite.time[v]))
  .sort(byVersion)
  .at(-1);
if (behind(pinned17, newest17))
  problems.push(`pglite17 ${pinned17}: ${newest17} is out`);
for (const id of Object.values(MODELS)) {
  const pricing = offered.get(id);
  if (!pricing) {
    problems.push(`${id}: no longer on the AI Gateway`);
    continue;
  }
  const now = [pricing.input, pricing.output].map(
    (usd) => Math.round(usd * 1e9) / 1e3,
  );
  if (String(now) !== String(prices[id]))
    problems.push(`${id}: costs ${now} per million, expected ${prices[id]}`);
}

console.log(problems.join("\n") || "All pins are current.");
process.exitCode = problems.length ? 1 : 0;
