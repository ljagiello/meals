// Reports pinned versions that Dependabot cannot update. Changes nothing.
// Not checked here: Postgres (supabase/config.jsonc and the dashboard).
import { readFileSync } from "node:fs";
import { MODEL } from "../src/features/imports/ai/models.ts";

async function get(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.json();
}

// Same 3-day wait as in dependabot.yml.
const settled = (date) => Date.now() - Date.parse(date) >= 3 * 86_400_000;
const byVersion = (a, b) => a.localeCompare(b, "en", { numeric: true });

const [pnpm, nodeReleases, prices, pglite] = await Promise.all([
  get("https://registry.npmjs.org/pnpm"),
  get("https://nodejs.org/dist/index.json"),
  get("https://ai-gateway.vercel.sh/v1/models"), // Anthropic's own list needs a key; this one is public and has the same prices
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
// Input and output, USD per million tokens. Change it together with the cost estimate.
const expected = [2, 10];
const listed = `anthropic/${MODEL.replace(/-(\d+)-(\d+)$/, "-$1.$2")}`;
const price = prices.data.find((m) => m.id === listed)?.pricing;
const costs =
  price &&
  [price.input, price.output].map((usd) => Math.round(usd * 1e9) / 1e3);
if (!costs) problems.push(`${MODEL}: no longer offered`);
else if (String(costs) !== String(expected))
  problems.push(`${MODEL}: costs ${costs} per million, expected ${expected}`);

console.log(problems.join("\n") || "All pins are current.");
process.exitCode = problems.length ? 1 : 0;
