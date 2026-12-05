#!/usr/bin/env node
// Rewrites src/data/oss-activity.snapshot.json: the fallback the Open Source
// section shows when GitHub cannot be reached at request time.
//
// Run weekly by .github/workflows/oss-snapshot.yml, or by hand:
//   GITHUB_TOKEN=... node scripts/update-oss-snapshot.mjs
//
// The file is replaced whole, so there is only ever one snapshot; older ones
// live in git history. Any failed call aborts before writing: a broken run
// must never replace a good snapshot with an empty one.
//
// Keep the queries in step with src/lib/contributions.ts.

import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const USER = "kripa-sindhu-007";
const WEEKS = 26;
const OUT = fileURLToPath(
  new URL("../src/data/oss-activity.snapshot.json", import.meta.url),
);

const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.error(
    "GITHUB_TOKEN is not set. The contribution calendar is GraphQL-only and needs a token.",
  );
  process.exit(1);
}
const headers = {
  Accept: "application/vnd.github+json",
  Authorization: `Bearer ${token}`,
  "User-Agent": "sde-portfolio-snapshot",
};

const ymd = (d) => d.toISOString().slice(0, 10);

/** Same window as the site: Sunday-first columns, the last one holding today. */
function windowStart(today) {
  const start = new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()),
  );
  start.setUTCDate(start.getUTCDate() - start.getUTCDay() - (WEEKS - 1) * 7);
  return start;
}

async function search(q) {
  const res = await fetch(
    `https://api.github.com/search/issues?q=${q}&per_page=100`,
    { headers },
  );
  if (!res.ok) throw new Error(`search "${q}" failed: HTTP ${res.status}`);
  const { items, incomplete_results } = await res.json();
  if (incomplete_results)
    throw new Error(`search "${q}" returned partial results`);
  // Only the fields the site reads, so the committed file stays small.
  return items.map((i) => ({
    number: i.number,
    title: i.title,
    html_url: i.html_url,
    repository_url: i.repository_url,
    state: i.state,
    created_at: i.created_at,
    merged_at: i.pull_request?.merged_at ?? null,
  }));
}

async function calendar(from, to) {
  const query = `query($login: String!, $from: DateTime!, $to: DateTime!) {
    user(login: $login) {
      contributionsCollection(from: $from, to: $to) {
        contributionCalendar { weeks { contributionDays { date contributionCount } } }
      }
    }
  }`;
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers,
    body: JSON.stringify({
      query,
      variables: {
        login: USER,
        from: from.toISOString(),
        to: to.toISOString(),
      },
    }),
  });
  if (!res.ok) throw new Error(`calendar failed: HTTP ${res.status}`);
  const json = await res.json();
  const weeks =
    json.data?.user?.contributionsCollection?.contributionCalendar?.weeks;
  if (!weeks)
    throw new Error(`calendar failed: ${JSON.stringify(json.errors ?? json)}`);
  // Quiet days are implied, so only days with contributions are stored.
  const days = {};
  for (const w of weeks)
    for (const d of w.contributionDays)
      if (d.contributionCount > 0) days[d.date] = d.contributionCount;
  return days;
}

const today = new Date();
const start = windowStart(today);
const since = ymd(start);
const self = `+-user:${USER}`;

const [authored, reviewed, issues, cal] = await Promise.all([
  search(`author:${USER}+type:pr${self}+created:>=${since}`),
  search(
    `reviewed-by:${USER}+type:pr+-author:${USER}${self}+updated:>=${since}`,
  ),
  search(`author:${USER}+type:issue${self}+created:>=${since}`),
  calendar(start, today),
]);

if (authored.length === 0)
  throw new Error(
    "no authored pull requests found; refusing to overwrite the snapshot",
  );

const snapshot = {
  capturedAt: ymd(today),
  authored,
  reviewed,
  issues,
  calendar: cal,
};
await writeFile(OUT, `${JSON.stringify(snapshot, null, 2)}\n`);

const total = Object.values(cal).reduce((n, c) => n + c, 0);
console.log(
  `snapshot ${snapshot.capturedAt}: ${authored.length} authored, ${reviewed.length} reviewed, ` +
    `${issues.length} issues, ${Object.keys(cal).length} active days, ${total} contributions`,
);
