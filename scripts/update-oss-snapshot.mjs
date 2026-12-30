#!/usr/bin/env node
// Rewrites src/data/oss-activity.snapshot.json: the fallback the Open Source
// section shows when GitHub or GitLab cannot be reached at request time.
//
// Run weekly by .github/workflows/oss-snapshot.yml, or by hand:
//   GITHUB_TOKEN=... node scripts/update-oss-snapshot.mjs
//
// The file is replaced whole, so there is only ever one snapshot; older ones
// live in git history. Any failed GitHub call aborts before writing: a broken
// run must never replace a good snapshot with an empty one. GitLab is
// unauthenticated and needs no token, and it can never block the GitHub
// refresh: if any GitLab call fails, the previous `gitlab` block is kept as it
// was (its own capturedAt included) and a warning is printed.
//
// Keep the queries in step with src/lib/contributions.ts.

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const USER = "kripa-sindhu-007";
// numeric gitlab.com id for the events feed; keep in step with src/lib/contributions.ts
const GITLAB_ID = 23102224;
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

const GITLAB_UA = { "User-Agent": "sde-portfolio" };

// Per GitLab request. The calls run in the same Promise.all as GitHub's, so a
// gitlab.com that stalls instead of refusing would otherwise hold the whole run
// past the workflow's 5-minute limit and cost GitHub its weekly refresh.
const GITLAB_TIMEOUT_MS = 15_000;

/** GET one page of the GitLab API. A further page means the window outgrew per_page=100, so fail rather than store a partial list. */
async function gitlab(path) {
  const res = await fetch(`https://gitlab.com/api/v4${path}`, {
    headers: GITLAB_UA,
    signal: AbortSignal.timeout(GITLAB_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`gitlab ${path} failed: HTTP ${res.status}`);
  if (res.headers.get("x-next-page"))
    throw new Error(`gitlab ${path} has more than one page`);
  return res.json();
}

/**
 * Everything GitLab contributes to the snapshot, or null when any part fails.
 * Never throws: GitLab must not block the GitHub refresh. Zero MRs is valid.
 */
async function gitlabBlock(since, capturedAt) {
  try {
    // The API reports the target project, which is where the MR counts.
    const mrs = await gitlab(
      `/merge_requests?author_username=${USER}&scope=all&state=all` +
        `&created_after=${since}T00:00:00Z&per_page=100`,
    );
    const authored = mrs.map((m) => ({
      repo: m.references.full.slice(0, m.references.full.lastIndexOf("!")),
      iid: m.iid,
      title: m.title,
      web_url: m.web_url,
      state: m.state,
      created_at: m.created_at,
      merged_at: m.merged_at ?? null,
    }));

    // One day earlier than the window, as the events feed compares by date.
    const dayBefore = new Date(`${since}T00:00:00Z`);
    dayBefore.setUTCDate(dayBefore.getUTCDate() - 1);
    const events = await gitlab(
      `/users/${GITLAB_ID}/events?action=created&target_type=issue` +
        `&after=${ymd(dayBefore)}&per_page=100`,
    );
    // Tasks, epics and other work items are not "issues filed".
    const filed = events.filter((e) => e.target_type === "Issue");
    const paths = new Map();
    for (const id of new Set(filed.map((e) => e.project_id)))
      paths.set(id, (await gitlab(`/projects/${id}`)).path_with_namespace);
    // Only the fields the site reads: events also carry author, public_email, note.
    const issues = filed.map((e) => {
      const repo = paths.get(e.project_id);
      return {
        repo,
        iid: e.target_iid,
        title: e.target_title,
        web_url: `https://gitlab.com/${repo}/-/issues/${e.target_iid}`,
        created_at: e.created_at,
      };
    });
    // A missing field would be saved into the snapshot and break the site's
    // fallback too, so reject the block (keeping the previous one) instead.
    // Keep in step with wellFormed in src/lib/contributions.ts.
    for (const i of [...authored, ...issues])
      if (
        typeof i.repo !== "string" ||
        !i.repo ||
        typeof i.iid !== "number" ||
        typeof i.title !== "string" ||
        typeof i.created_at !== "string"
      )
        throw new Error(`malformed GitLab item: ${JSON.stringify(i)}`);

    // The profile calendar is a web endpoint, not the API: no pagination, no /api/v4.
    const res = await fetch(`https://gitlab.com/users/${USER}/calendar.json`, {
      headers: GITLAB_UA,
      signal: AbortSignal.timeout(GITLAB_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`calendar.json failed: HTTP ${res.status}`);
    const raw = await res.json();
    if (
      raw === null ||
      typeof raw !== "object" ||
      Array.isArray(raw) ||
      !Object.values(raw).every((n) => typeof n === "number")
    )
      throw new Error("calendar.json has an unexpected shape");
    const calendar = {};
    for (const [date, n] of Object.entries(raw))
      if (date >= since && n > 0) calendar[date] = n;

    return { capturedAt, authored, issues, calendar };
  } catch (err) {
    console.warn(`gitlab: ${err.message}`);
    return null;
  }
}

const today = new Date();
const start = windowStart(today);
const since = ymd(start);
const self = `+-user:${USER}`;

const [authored, reviewed, issues, cal, freshGitlab] = await Promise.all([
  search(`author:${USER}+type:pr${self}+created:>=${since}`),
  search(
    `reviewed-by:${USER}+type:pr+-author:${USER}${self}+updated:>=${since}`,
  ),
  search(`author:${USER}+type:issue${self}+created:>=${since}`),
  calendar(start, today),
  gitlabBlock(since, ymd(today)),
]);

if (authored.length === 0)
  throw new Error(
    "no authored pull requests found; refusing to overwrite the snapshot",
  );

let previous = {};
try {
  previous = JSON.parse(await readFile(OUT, "utf8"));
} catch (err) {
  console.warn(
    `previous snapshot unreadable, treating its gitlab block as empty: ${err.message}`,
  );
}
const gitlabNote = freshGitlab
  ? null
  : "a GitLab call failed, see the warning above";
const gl = freshGitlab ??
  previous.gitlab ?? {
    capturedAt: ymd(today),
    authored: [],
    issues: [],
    calendar: {},
  };

const snapshot = {
  capturedAt: ymd(today),
  authored,
  reviewed,
  issues,
  calendar: cal,
  gitlab: gl,
};
await writeFile(OUT, `${JSON.stringify(snapshot, null, 2)}\n`);

const total = Object.values(cal).reduce((n, c) => n + c, 0);
console.log(
  `snapshot ${snapshot.capturedAt}: ${authored.length} authored, ${reviewed.length} reviewed, ` +
    `${issues.length} issues, ${Object.keys(cal).length} active days, ${total} contributions; ` +
    (gitlabNote
      ? `gitlab: kept previous (${gitlabNote})`
      : `gitlab: ${gl.authored.length} MRs, ${gl.issues.length} issues, ` +
        `${Object.keys(gl.calendar).length} active days, ` +
        `${Object.values(gl.calendar).reduce((n, c) => n + c, 0)} contributions`),
);
