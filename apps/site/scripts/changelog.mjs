// Writes src/data/changelog.json from the merged pull requests on GitHub,
// grouped by day. Run by hand or by the release workflow:
//   node apps/site/scripts/changelog.mjs
// GITHUB_TOKEN is optional (raises the API rate limit). PRS_JSON=<file> reads
// a saved copy of the API's pull request list instead of calling GitHub.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const REPO = "shubhranshu-248/framewright";
const out = fileURLToPath(new URL("../src/data/changelog.json", import.meta.url));
const headers = { accept: "application/vnd.github+json", "user-agent": "framewright-site-build" };
if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

const KINDS = { feat: "new", fix: "fixed", perf: "faster" };

/** "feat(color): tool tabs for grading" -> { kind: "new", area: "color", text: "Tool tabs for grading" } */
export function parseTitle(title) {
  const m = /^(\w+)(?:\(([^)]+)\))?!?:\s*(.+)$/.exec(title.trim());
  if (!m) return null;
  const kind = KINDS[m[1]];
  if (!kind) return null;
  const text = m[3].charAt(0).toUpperCase() + m[3].slice(1);
  return { kind, area: m[2] ?? "", text };
}

async function fetchPrs() {
  if (process.env.PRS_JSON) return JSON.parse(readFileSync(process.env.PRS_JSON, "utf8"));
  const prs = [];
  for (let page = 1; page < 50; page++) {
    const res = await fetch(`https://api.github.com/repos/${REPO}/pulls?state=closed&per_page=100&page=${page}`, { headers });
    if (!res.ok) throw new Error(`GitHub API ${res.status}`);
    const batch = await res.json();
    prs.push(...batch);
    if (batch.length < 100) break;
  }
  return prs;
}

async function main() {
  const prs = await fetchPrs();
  const days = new Map();
  for (const pr of prs) {
    if (!pr.merged_at) continue;
    const entry = parseTitle(pr.title);
    if (!entry) continue;
    const day = pr.merged_at.slice(0, 10);
    if (!days.has(day)) days.set(day, []);
    days.get(day).push({ pr: pr.number, ...entry });
  }
  const log = [...days.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([day, items]) => ({ day, items: items.sort((a, b) => a.pr - b.pr) }));
  writeFileSync(out, `${JSON.stringify(log, null, 1)}\n`);
  console.log(`changelog: ${log.length} days, ${log.reduce((n, d) => n + d.items.length, 0)} entries`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
