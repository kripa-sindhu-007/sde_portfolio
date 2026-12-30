// Server-only, like lib/github.ts: fetched in the page's server component and
// cached for a day, so the browser makes no GitHub calls.
import snapshot from "@/data/oss-activity.snapshot.json";

const USER = "kripa-sindhu-007";
// numeric gitlab.com id for the events feed; keep in step with scripts/update-oss-snapshot.mjs
const GITLAB_ID = 23102224;
const GITLAB_API = "https://gitlab.com/api/v4";
// A web endpoint, not the API: gitlab.com serves the profile calendar here only.
const GITLAB_CALENDAR = `https://gitlab.com/users/${USER}/calendar.json`;
const DAY = 60 * 60 * 24;
export const WEEKS = 26;

/**
 * Membership and role PRs into open-feature/community are paperwork, not
 * contributions. Counting them would also announce the approver nomination
 * before it is merged.
 */
const EXCLUDED_REPOS = new Set([
  "open-feature/community",
  // GitLab's equivalent: the new-contributor checklist issue, also paperwork.
  "gitlab-community/community-members/onboarding",
]);

type Host = "github" | "gitlab";

/**
 * One pull/merge request or issue, whichever host it came from. build() only
 * ever sees this shape, so every host is counted by the same code path.
 */
type Item = {
  host: Host;
  /** owner/name on GitHub; the full namespace path on GitLab, which can be nested */
  repo: string;
  /** GitHub number, GitLab iid */
  number: number;
  title: string;
  url: string;
  state: "open" | "closed";
  created_at: string;
  merged_at: string | null;
};

type SearchItem = {
  number: number;
  title: string;
  html_url: string;
  repository_url: string;
  state: string;
  created_at: string;
  merged_at: string | null;
};

/** Fields kept from GET /merge_requests. `repo` is the target project, cut from references.full. */
type GitLabMR = {
  repo: string;
  iid: number;
  title: string;
  web_url: string;
  /** "opened" | "merged" | "closed" | "locked"; typed string because the snapshot JSON import infers string */
  state: string;
  created_at: string;
  merged_at: string | null;
};

/** From the public events feed (action=created, target_type=Issue); repo via GET /projects/:id. */
type GitLabIssue = {
  repo: string;
  iid: number;
  title: string;
  web_url: string;
  created_at: string;
};

type RawSearchItem = Omit<SearchItem, "merged_at"> & {
  pull_request?: { merged_at: string | null };
};

export type OssPR = {
  host: Host;
  repo: string;
  number: number;
  title: string;
  url: string;
  state: "merged" | "review";
  /** YYYY-MM-DD: merge day for merged work, opening day for work in review */
  date: string;
  /** native short ref, built once in refOf: "go-sdk#618", "cli!4875" */
  ref: string;
};

export type DayCell = {
  /** YYYY-MM-DD */
  date: string;
  /** shade intensity: GitHub + GitLab, raised to the upstream event count when that is higher */
  count: number;
  /** GitHub's own number for the day: commits, PRs, reviews and issues, own repos included */
  contributions: number;
  /** gitlab.com's own number for the day: its profile calendar, own namespace included */
  gitlab: number;
  /** upstream events only, e.g. "merged go-sdk#618", for the readout */
  events: string[];
  /** past the end of the window (later this week): drawn empty, not as zero */
  future: boolean;
};

export type OssActivity = {
  /** WEEKS columns of 7 days, Sunday first, oldest column first */
  weeks: DayCell[][];
  stats: { merged: number; reviewed: number; issues: number; repos: number };
  /** merged pull requests per repository, largest first */
  mergedByRepo: { host: Host; repo: string; count: number }[];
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
  /** false when the GitLab lists or calendar come from the snapshot */
  gitlabLive: boolean;
  /** sum of `gitlab` over the window: the figure gitlab.com's profile calendar shows */
  gitlabContributions: number;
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

/**
 * gitlab.com's profile calendar: date -> count, active days only. It is an
 * undocumented web endpoint, so parse defensively and treat any surprise
 * (Cloudflare HTML, a new shape) as "unavailable" so the snapshot is used.
 */
/** Per GitLab request; past this the snapshot is used instead. */
const GITLAB_TIMEOUT_MS = 10_000;

async function gitlabCalendar(): Promise<Map<string, number> | null> {
  try {
    const res = await fetch(GITLAB_CALENDAR, {
      headers: { "User-Agent": "sde-portfolio" },
      // A stalled gitlab.com must not hold up the page render: give up and use the snapshot.
      signal: AbortSignal.timeout(GITLAB_TIMEOUT_MS),
      next: { revalidate: DAY },
    });
    if (!res.ok) return null;
    const raw: unknown = await res.json();
    if (
      raw === null ||
      typeof raw !== "object" ||
      Array.isArray(raw) ||
      !Object.values(raw).every((n) => typeof n === "number")
    )
      return null;
    return new Map(Object.entries(raw as Record<string, number>));
  } catch {
    return null;
  }
}

/** One GitLab API page, or null on any failure. First page only: 26 weeks never nears per_page=100. */
async function gitlab<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`${GITLAB_API}${path}`, {
      headers: { "User-Agent": "sde-portfolio" },
      signal: AbortSignal.timeout(GITLAB_TIMEOUT_MS),
      next: { revalidate: DAY },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/** MRs plus issues filed since `since`; null if any part fails, so the pair falls back together. */
async function gitlabLists(
  since: string,
): Promise<{ authored: GitLabMR[]; issues: GitLabIssue[] } | null> {
  const dayBefore = new Date(`${since}T00:00:00Z`);
  dayBefore.setUTCDate(dayBefore.getUTCDate() - 1);
  const [mrs, events] = await Promise.all([
    gitlab<(Omit<GitLabMR, "repo"> & { references: { full: string } })[]>(
      `/merge_requests?author_username=${USER}&scope=all&state=all` +
        `&created_after=${since}T00:00:00Z&per_page=100`,
    ),
    gitlab<
      {
        target_type: string;
        target_iid: number;
        target_title: string;
        project_id: number;
        created_at: string;
      }[]
    >(
      `/users/${GITLAB_ID}/events?action=created&target_type=issue` +
        `&after=${ymd(dayBefore)}&per_page=100`,
    ),
  ]);
  // A 200 is not proof of shape (an error envelope, a proxy page): anything
  // unexpected below means null, like every other fetcher here, never a throw
  // that would take the whole page render down with it.
  if (!Array.isArray(mrs) || !Array.isArray(events)) return null;
  try {
    // Tasks, epics and other work items are not "issues filed".
    const filed = events.filter((e) => e.target_type === "Issue");
    const paths = new Map<number, string>();
    for (const id of new Set(filed.map((e) => e.project_id))) {
      const project = await gitlab<{ path_with_namespace: string }>(
        `/projects/${id}`,
      );
      if (!project) return null;
      paths.set(id, project.path_with_namespace);
    }

    // Pick fields explicitly, never spread: events also carry author, public_email, note.
    const lists = {
      authored: mrs.map((m) => ({
        // The API reports the target project, which is where the MR counts.
        repo: m.references.full.slice(0, m.references.full.lastIndexOf("!")),
        iid: m.iid,
        title: m.title,
        web_url: m.web_url,
        state: m.state,
        created_at: m.created_at,
        merged_at: m.merged_at ?? null,
      })),
      issues: filed.map((e) => {
        const repo = paths.get(e.project_id)!;
        return {
          repo,
          iid: e.target_iid,
          title: e.target_title,
          web_url: `https://gitlab.com/${repo}/-/issues/${e.target_iid}`,
          created_at: e.created_at,
        };
      }),
    };
    // Arrays of the right length can still hold items missing a field; one
    // undefined repo or date would throw later in build(), outside any guard.
    return [...lists.authored, ...lists.issues].every(wellFormed)
      ? lists
      : null;
  } catch {
    return null;
  }
}

/** The fields build() reads from a GitLab item, all present and the right type. Keep in step with the snapshot script. */
const wellFormed = (i: {
  repo: unknown;
  iid: unknown;
  title: unknown;
  created_at: unknown;
}) =>
  typeof i.repo === "string" &&
  i.repo.length > 0 &&
  typeof i.iid === "number" &&
  typeof i.title === "string" &&
  typeof i.created_at === "string";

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
// Last segment, not [1]: GitLab paths can be nested (group/subgroup/project).
// Identical to before for every GitHub owner/name.
const shortRepo = (repo: string) => repo.split("/").slice(-1)[0];

/** Converts a GitHub search hit; repoOf is applied here, once, and nowhere else. */
const fromGitHub = (i: SearchItem): Item => ({
  host: "github",
  repo: repoOf(i.repository_url),
  number: i.number,
  title: i.title,
  url: i.html_url,
  state: i.state === "open" ? "open" : "closed",
  created_at: i.created_at,
  merged_at: i.merged_at,
});

const fromGitLabMR = (m: GitLabMR): Item => ({
  host: "gitlab",
  repo: m.repo,
  number: m.iid,
  title: m.title,
  url: m.web_url,
  state: m.state === "opened" || m.state === "locked" ? "open" : "closed",
  created_at: m.created_at,
  merged_at: m.merged_at,
});

const fromGitLabIssue = (i: GitLabIssue): Item => ({
  host: "gitlab",
  repo: i.repo,
  number: i.iid,
  title: i.title,
  url: i.web_url,
  // build() never reads an issue's state.
  state: "open",
  created_at: i.created_at,
  merged_at: null,
});

/**
 * The one place a ref is spelled, for the lists and the heatmap labels alike:
 * GitLab calls a pull request a merge request and writes it `!4875`; issues
 * are `#` on both hosts.
 */
const refOf = (
  i: { host: Host; repo: string; number: number },
  kind: "pr" | "issue",
) =>
  `${shortRepo(i.repo)}${i.host === "gitlab" && kind === "pr" ? "!" : "#"}${i.number}`;

/** Repos are keyed by host too, so a GitHub and a GitLab project never merge. */
const repoKey = (i: { host: Host; repo: string }) => `${i.host}:${i.repo}`;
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
  items: { authored: Item[]; reviewed: Item[]; issues: Item[] },
  /** per host: its calendar, and the last day it covers; later days fall back to that host's upstream events */
  github: { days: ReadonlyMap<string, number>; until: string },
  gitlab: { days: ReadonlyMap<string, number>; until: string },
  today: Date,
  live: boolean,
  calendarLive: boolean,
  gitlabLive: boolean,
): OssActivity {
  // Paperwork repos, plus anything in this account's own namespace: GitHub's
  // `-user:` already drops those, but a GitLab fork would slip through.
  const keep = (i: Item) =>
    !EXCLUDED_REPOS.has(i.repo) && !i.repo.startsWith(`${USER}/`);
  const authored = items.authored.filter(keep);
  const reviewed = items.reviewed.filter(keep);
  const issues = items.issues.filter(keep);

  const start = windowStart(today);
  const startDay = ymd(start);
  const todayDay = ymd(today);

  const events = new Map<string, { host: Host; label: string }[]>();
  const add = (day: string, host: Host, label: string) => {
    if (day < startDay || day > todayDay) return;
    events.set(day, [...(events.get(day) ?? []), { host, label }]);
  };
  for (const pr of authored) {
    const ref = refOf(pr, "pr");
    add(dayOf(pr.created_at), pr.host, `opened ${ref}`);
    if (pr.merged_at) add(dayOf(pr.merged_at), pr.host, `merged ${ref}`);
  }
  for (const issue of issues) {
    add(dayOf(issue.created_at), issue.host, `filed ${refOf(issue, "issue")}`);
  }

  const weeks: DayCell[][] = [];
  const cursor = new Date(start);
  for (let w = 0; w < WEEKS; w++) {
    const week: DayCell[] = [];
    for (let d = 0; d < 7; d++) {
      const date = ymd(cursor);
      const list = events.get(date) ?? [];
      // Past a calendar's end, that host's own upstream events stand in for it.
      const hostEvents = (host: Host) =>
        list.filter((e) => e.host === host).length;
      const contributions =
        date <= github.until
          ? (github.days.get(date) ?? 0)
          : hostEvents("github");
      const gitlabCount =
        date <= gitlab.until
          ? (gitlab.days.get(date) ?? 0)
          : hostEvents("gitlab");
      week.push({
        date,
        // GitHub does not count a maintainer merging your pull request as your
        // contribution; the merge still earns its day a square.
        count: Math.max(contributions + gitlabCount, list.length),
        contributions,
        gitlab: gitlabCount,
        events: list.map((e) => e.label),
        future: date > todayDay,
      });
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    weeks.push(week);
  }

  const toPR = (i: Item): OssPR => ({
    host: i.host,
    repo: i.repo,
    number: i.number,
    title: stripPrefix(i.title),
    url: i.url,
    state: i.merged_at ? "merged" : "review",
    date: dayOf(i.merged_at ?? i.created_at),
    ref: refOf(i, "pr"),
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

  const repoCounts = new Map<
    string,
    { host: Host; repo: string; count: number }
  >();
  for (const pr of merged) {
    const key = repoKey(pr);
    const entry = repoCounts.get(key) ?? {
      host: pr.host,
      repo: pr.repo,
      count: 0,
    };
    entry.count++;
    repoCounts.set(key, entry);
  }

  const repos = new Set([...authored, ...reviewed, ...issues].map(repoKey));

  return {
    weeks,
    stats: {
      merged: merged.length,
      reviewed: reviewed.length,
      issues: issues.length,
      repos: repos.size,
    },
    mergedByRepo: [...repoCounts.values()].sort(
      (a, b) => b.count - a.count || a.repo.localeCompare(b.repo),
    ),
    merged,
    inReview,
    live,
    calendarLive,
    totalContributions: weeks.flat().reduce((n, c) => n + c.contributions, 0),
    gitlabLive,
    gitlabContributions: weeks.flat().reduce((n, c) => n + c.gitlab, 0),
  };
}

const snapshotCalendar = new Map(Object.entries(snapshot.calendar));
const snapshotGitlabCalendar = new Map(
  Object.entries(snapshot.gitlab.calendar),
);

/**
 * Six months on GitHub and GitLab, in two layers:
 *
 * - the heatmap counts every contribution (each host's own calendar, summed),
 *   so work on personal projects fills in the weeks between upstream pull
 *   requests;
 * - the stats and pull/merge request lists count only projects other people
 *   maintain. `-user:` excludes this account's own GitHub repositories, as in
 *   lib/github.ts, and build() drops the own-namespace GitLab ones, so every
 *   row there is work a maintainer had to accept.
 *
 * Four sources, each falling back only to its own part of the snapshot so one
 * failing source never drags the others back to cached data: GitHub lists,
 * GitHub calendar, GitLab lists, GitLab calendar.
 */
export async function getOssActivity(): Promise<OssActivity> {
  const today = new Date();
  const start = windowStart(today);
  const since = ymd(start);
  const self = `+-user:${USER}`;

  const [authored, reviewed, issues, liveCalendar, glLists, glCalendar] =
    await Promise.all([
      search(`author:${USER}+type:pr${self}+created:>=${since}`),
      search(
        `reviewed-by:${USER}+type:pr+-author:${USER}${self}+updated:>=${since}`,
      ),
      search(`author:${USER}+type:issue${self}+created:>=${since}`),
      contributionCalendar(start, today),
      gitlabLists(since),
      gitlabCalendar(),
    ]);

  const calendarLive = liveCalendar !== null;
  const github = {
    days: liveCalendar ?? snapshotCalendar,
    until: calendarLive ? ymd(today) : snapshot.capturedAt,
  };
  const glCalendarLive = glCalendar !== null;
  const gitlabCal = {
    days: glCalendar ?? snapshotGitlabCalendar,
    until: glCalendarLive ? ymd(today) : snapshot.gitlab.capturedAt,
  };
  const gitlabLive = glLists !== null && glCalendarLive;

  const gl = {
    authored: (glLists?.authored ?? snapshot.gitlab.authored).map(fromGitLabMR),
    issues: (glLists?.issues ?? snapshot.gitlab.issues).map(fromGitLabIssue),
  };

  if (authored?.length && reviewed && issues) {
    return build(
      {
        authored: [...authored.map(fromGitHub), ...gl.authored],
        reviewed: reviewed.map(fromGitHub),
        issues: [...issues.map(fromGitHub), ...gl.issues],
      },
      github,
      gitlabCal,
      today,
      true,
      calendarLive,
      gitlabLive,
    );
  }
  // The snapshot is drawn against the day it was taken, so a stale copy shows
  // an honest window instead of an empty tail of "quiet" weeks. Only GitHub's
  // lists move the window: a GitLab failure never does.
  return build(
    {
      authored: [...snapshot.authored.map(fromGitHub), ...gl.authored],
      reviewed: snapshot.reviewed.map(fromGitHub),
      issues: [...snapshot.issues.map(fromGitHub), ...gl.issues],
    },
    github,
    gitlabCal,
    new Date(`${snapshot.capturedAt}T12:00:00Z`),
    false,
    calendarLive,
    gitlabLive,
  );
}
