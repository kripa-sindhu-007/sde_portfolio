// Server-only, like lib/github.ts: fetched in the page's server component and
// cached for a day, so the browser makes no GitHub calls.
import snapshot from "@/data/oss-activity.snapshot.json";

const USER = "kripa-sindhu-007";
const DAY = 60 * 60 * 24;
export const WEEKS = 26;

/**
 * Membership and role PRs into open-feature/community are paperwork, not
 * contributions. Counting them would also announce the approver nomination
 * before it is merged.
 */
const EXCLUDED_REPOS = new Set(["open-feature/community"]);

type SearchItem = {
  number: number;
  title: string;
  html_url: string;
  repository_url: string;
  state: string;
  created_at: string;
  merged_at: string | null;
};

type RawSearchItem = Omit<SearchItem, "merged_at"> & {
  pull_request?: { merged_at: string | null };
};

export type OssPR = {
  repo: string;
  number: number;
  title: string;
  url: string;
  state: "merged" | "review";
  /** YYYY-MM-DD: merge day for merged work, opening day for work in review */
  date: string;
};

export type DayCell = {
  /** YYYY-MM-DD */
  date: string;
  /** shade intensity: GitHub's count, raised to the upstream event count when that is higher */
  count: number;
  /** GitHub's own number for the day: commits, PRs, reviews and issues, own repos included */
  contributions: number;
  /** upstream events only, e.g. "merged go-sdk#618", for the readout */
  events: string[];
  /** past the end of the window (later this week): drawn empty, not as zero */
  future: boolean;
};

export type OssActivity = {
  /** WEEKS columns of 7 days, Sunday first, oldest column first */
  weeks: DayCell[][];
  stats: { merged: number; reviewed: number; issues: number; repos: number };
  /** authored pull requests per organisation, largest first */
  orgs: { org: string; count: number }[];
  /** merged work, newest first */
  merged: OssPR[];
  /** still open, newest first */
  inReview: OssPR[];
  /** false when the API refused and the committed snapshot is shown instead */
  live: boolean;
  /** false when the heatmap's day counts come from the committed snapshot */
  calendarLive: boolean;
  /** sum of `contributions` over the window: the figure GitHub's profile shows */
  totalContributions: number;
};

/**
 * GitHub's own contribution calendar: the numbers on the profile page. Only
 * the GraphQL API exposes it, and GraphQL needs a token, so without
 * GITHUB_TOKEN this returns null and the snapshot's calendar is used.
 *
 * The token needs no repository permissions. With the owner's token the
 * calendar also counts private contributions, as numbers only: no repository
 * name or title is ever returned for them.
 */
async function contributionCalendar(
  from: Date,
  to: Date,
): Promise<Map<string, number> | null> {
  const token = process.env.GITHUB_TOKEN;
  if (!token) return null;
  const query = `query($login: String!, $from: DateTime!, $to: DateTime!) {
    user(login: $login) {
      contributionsCollection(from: $from, to: $to) {
        contributionCalendar { weeks { contributionDays { date contributionCount } } }
      }
    }
  }`;
  try {
    const res = await fetch("https://api.github.com/graphql", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        query,
        variables: {
          login: USER,
          from: from.toISOString(),
          to: to.toISOString(),
        },
      }),
      next: { revalidate: DAY },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      data?: {
        user?: {
          contributionsCollection: {
            contributionCalendar: {
              weeks: {
                contributionDays: { date: string; contributionCount: number }[];
              }[];
            };
          };
        };
      };
    };
    const weeks =
      json.data?.user?.contributionsCollection.contributionCalendar.weeks;
    if (!weeks) return null;
    return new Map(
      weeks.flatMap((w) =>
        w.contributionDays.map((d) => [d.date, d.contributionCount] as const),
      ),
    );
  } catch {
    return null;
  }
}

async function search(q: string): Promise<SearchItem[] | null> {
  const headers: HeadersInit = { Accept: "application/vnd.github+json" };
  // Optional: unauthenticated search allows 10 requests/minute, which a daily
  // revalidation never approaches. A token only buys headroom.
  if (process.env.GITHUB_TOKEN)
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  try {
    const res = await fetch(
      `https://api.github.com/search/issues?q=${q}&per_page=100`,
      {
        headers,
        next: { revalidate: DAY },
      },
    );
    if (!res.ok) return null;
    const { items } = (await res.json()) as { items: RawSearchItem[] };
    return items.map(({ pull_request, ...i }) => ({
      ...i,
      merged_at: pull_request?.merged_at ?? null,
    }));
  } catch {
    return null;
  }
}

const repoOf = (url: string) => url.split("/").slice(-2).join("/");
const shortRepo = (repo: string) => repo.split("/")[1];
const dayOf = (iso: string) => iso.slice(0, 10);
const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** Conventional-commit prefixes mean nothing outside the repo they came from. */
const stripPrefix = (title: string) =>
  title
    .replace(/^(fix|feat|docs|chore|refactor|test|perf)(\([^)]*\))?:\s*/, "")
    .replace(/\.?\s*Fixes #\d+\.?$/i, "");

/** Sunday that starts the first column, so the last column holds today. */
function windowStart(today: Date): Date {
  const start = new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()),
  );
  start.setUTCDate(start.getUTCDate() - start.getUTCDay() - (WEEKS - 1) * 7);
  return start;
}

function build(
  authored: SearchItem[],
  reviewed: SearchItem[],
  issues: SearchItem[],
  calendar: ReadonlyMap<string, number>,
  /** last day the calendar covers; later days fall back to upstream events */
  calendarUntil: string,
  today: Date,
  live: boolean,
  calendarLive: boolean,
): OssActivity {
  const keep = (i: SearchItem) => !EXCLUDED_REPOS.has(repoOf(i.repository_url));
  authored = authored.filter(keep);
  reviewed = reviewed.filter(keep);
  issues = issues.filter(keep);

  const start = windowStart(today);
  const startDay = ymd(start);
  const todayDay = ymd(today);

  const events = new Map<string, string[]>();
  const add = (day: string, label: string) => {
    if (day < startDay || day > todayDay) return;
    events.set(day, [...(events.get(day) ?? []), label]);
  };
  for (const pr of authored) {
    const ref = `${shortRepo(repoOf(pr.repository_url))}#${pr.number}`;
    add(dayOf(pr.created_at), `opened ${ref}`);
    if (pr.merged_at) add(dayOf(pr.merged_at), `merged ${ref}`);
  }
  for (const issue of issues) {
    add(
      dayOf(issue.created_at),
      `filed ${shortRepo(repoOf(issue.repository_url))}#${issue.number}`,
    );
  }

  const weeks: DayCell[][] = [];
  const cursor = new Date(start);
  for (let w = 0; w < WEEKS; w++) {
    const week: DayCell[] = [];
    for (let d = 0; d < 7; d++) {
      const date = ymd(cursor);
      const list = events.get(date) ?? [];
      const contributions =
        date <= calendarUntil ? (calendar.get(date) ?? 0) : list.length;
      week.push({
        date,
        // GitHub does not count a maintainer merging your pull request as your
        // contribution; the merge still earns its day a square.
        count: Math.max(contributions, list.length),
        contributions,
        events: list,
        future: date > todayDay,
      });
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    weeks.push(week);
  }

  const toPR = (i: SearchItem): OssPR => ({
    repo: repoOf(i.repository_url),
    number: i.number,
    title: stripPrefix(i.title),
    url: i.html_url,
    state: i.merged_at ? "merged" : "review",
    date: dayOf(i.merged_at ?? i.created_at),
  });
  const byDateDesc = (a: OssPR, b: OssPR) => b.date.localeCompare(a.date);

  const merged = authored
    .filter((i) => i.merged_at)
    .map(toPR)
    .sort(byDateDesc);
  const inReview = authored
    .filter((i) => i.state === "open")
    .map(toPR)
    .sort(byDateDesc);

  const orgCounts = new Map<string, number>();
  for (const pr of authored) {
    const org = repoOf(pr.repository_url).split("/")[0];
    orgCounts.set(org, (orgCounts.get(org) ?? 0) + 1);
  }

  const repos = new Set(
    [...authored, ...reviewed, ...issues].map((i) => repoOf(i.repository_url)),
  );

  return {
    weeks,
    stats: {
      merged: merged.length,
      reviewed: reviewed.length,
      issues: issues.length,
      repos: repos.size,
    },
    orgs: [...orgCounts]
      .map(([org, count]) => ({ org, count }))
      .sort((a, b) => b.count - a.count),
    merged,
    inReview,
    live,
    calendarLive,
    totalContributions: weeks.flat().reduce((n, c) => n + c.contributions, 0),
  };
}

const snapshotCalendar = new Map(Object.entries(snapshot.calendar));

/**
 * Six months on GitHub, in two layers:
 *
 * - the heatmap counts every contribution (GitHub's own calendar), so work on
 *   personal projects fills in the weeks between upstream pull requests;
 * - the stats and pull request lists count only repositories other people
 *   maintain. `-user:` excludes this account's own repositories, as in
 *   lib/github.ts, so every row there is work a maintainer had to accept.
 */
export async function getOssActivity(): Promise<OssActivity> {
  const today = new Date();
  const start = windowStart(today);
  const since = ymd(start);
  const self = `+-user:${USER}`;

  const [authored, reviewed, issues, liveCalendar] = await Promise.all([
    search(`author:${USER}+type:pr${self}+created:>=${since}`),
    search(
      `reviewed-by:${USER}+type:pr+-author:${USER}${self}+updated:>=${since}`,
    ),
    search(`author:${USER}+type:issue${self}+created:>=${since}`),
    contributionCalendar(start, today),
  ]);

  const calendar = liveCalendar ?? snapshotCalendar;
  const calendarLive = liveCalendar !== null;
  const calendarUntil = calendarLive ? ymd(today) : snapshot.capturedAt;

  if (authored?.length && reviewed && issues) {
    return build(
      authored,
      reviewed,
      issues,
      calendar,
      calendarUntil,
      today,
      true,
      calendarLive,
    );
  }
  // The snapshot is drawn against the day it was taken, so a stale copy shows
  // an honest window instead of an empty tail of "quiet" weeks.
  return build(
    snapshot.authored,
    snapshot.reviewed,
    snapshot.issues,
    calendar,
    calendarUntil,
    new Date(`${snapshot.capturedAt}T12:00:00Z`),
    false,
    calendarLive,
  );
}
