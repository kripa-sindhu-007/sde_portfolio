"use client";

import { useState } from "react";
import { motion } from "motion/react";
import { SiGithub, SiGitlab } from "react-icons/si";
import type { DayCell, OssActivity, OssPR } from "@/lib/contributions";

const GITHUB_USERNAME = "kripa-sindhu-007";
const GITLAB_USERNAME = "kripa-sindhu-007";
const ALL_PRS_URL = `https://github.com/pulls?q=author%3A${GITHUB_USERNAME}+is%3Apr+-user%3A${GITHUB_USERNAME}`;
/* GitLab has no public cross-project MR list (unlike github.com/pulls), so this
   points at the one project contributed to. Revisit if a second GitLab project
   appears. */
const ALL_MRS_URL = `https://gitlab.com/gitlab-org/cli/-/merge_requests?author_username=${GITLAB_USERNAME}&state=all`;

/* Theme-aware colour, same helper as Projects: follows the ThemePicker accent. */
const pc = (pct: number) =>
  `color-mix(in srgb, var(--color-primary) ${pct}%, transparent)`;
/* Open-source days are "lit": a bright ring plus a glow in the accent colour.
   No new hue, so it follows the ThemePicker like everything else. Classes
   rather than an inline box-shadow so the ring can thin out on small squares. */
/** repositories listed under "Merged into" before the rest fold into "+n more" */
const REPO_ROWS = 5;
/* One shade per listed repo in the share bar, strongest first; the folded
   "+n more" repos share the faintest. */
const SHARE_FILL = [pc(100), pc(68), pc(46), pc(32), pc(22)];
const MORE_FILL = pc(12);

const LIT =
  "ring-1 lg:ring-[1.5px] ring-on-surface/75 shadow-[0_0_10px_color-mix(in_srgb,var(--color-primary)_60%,transparent)]";
const EMPTY_FILL =
  "color-mix(in srgb, var(--color-surface-container-highest) 55%, transparent)";

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** Parsed by hand: `new Date("2026-09-07")` is UTC and can render as the 6th. */
function shortDate(day: string) {
  const [, m, d] = day.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}

const reveal = {
  initial: { opacity: 0, y: 40, filter: "blur(8px)" },
  whileInView: { opacity: 1, y: 0, filter: "blur(0px)" },
  viewport: { once: true, margin: "-80px" },
} as const;
const ease = [0.22, 1, 0.36, 1] as const;

/* ── Heatmap ── */

function level(count: number) {
  if (count === 0) return 0;
  // Cut at the calendar's quartiles (2 / 5 / 11 a day over these six months),
  // so each shade covers a similar number of days.
  if (count <= 2) return 1;
  if (count <= 5) return 2;
  if (count <= 11) return 3;
  return 4;
}

/** "6 contributions · merged go-sdk#574": the total, then any upstream events. */
function dayLog(cell: DayCell) {
  const parts = [];
  const total = cell.contributions + cell.gitlab;
  if (total) parts.push(`${total} contribution${total === 1 ? "" : "s"}`);
  if (cell.events.length) parts.push(cell.events.join(", "));
  return parts.join(" · ") || "quiet day";
}
const LEVEL_FILL = [EMPTY_FILL, pc(22), pc(42), pc(68), pc(100)];

const DAY_LABELS = ["", "Mon", "", "Wed", "", "Fri", ""];

/**
 * A CSS grid rather than a scaled SVG: the 26 week columns share the card's
 * width, while each square stays capped at a fixed size. On a wide card the
 * columns spread apart instead of the squares and labels ballooning.
 */
function Heatmap({
  weeks,
  onFocus,
}: {
  weeks: DayCell[][];
  onFocus: (c: DayCell | null) => void;
}) {
  // A month label sits over the column holding that month's 1st; the first
  // column is labelled only if it starts a month, so labels never collide.
  // A 1st still in the future does not count: in the week of 28 Dec the last
  // column shows only December days, and labelling it "Jan" reads as if they
  // were January's.
  const monthOf = (week: DayCell[]) => {
    const first = week.find((c) => c.date.endsWith("-01") && !c.future);
    return first ? MONTHS[Number(first.date.slice(5, 7)) - 1] : "";
  };

  const active = weeks.flat().filter((c) => c.count > 0).length;

  return (
    <div
      role="img"
      aria-label={`Contribution heatmap across GitHub and GitLab: activity on ${active} days over the last ${weeks.length} weeks`}
      onMouseLeave={() => onFocus(null)}
      className="grid gap-x-[3px] gap-y-[4px] lg:gap-y-[7px] items-center"
      style={{
        gridTemplateColumns: `auto repeat(${weeks.length}, minmax(0, 1fr))`,
      }}
    >
      {/* Month row */}
      <span />
      {weeks.map((week) => (
        <span
          key={`m-${week[0].date}`}
          className="font-mono text-[9px] text-on-surface-variant/40 whitespace-nowrap overflow-visible h-3 leading-3 justify-self-center w-full max-w-[22px]"
        >
          {monthOf(week)}
        </span>
      ))}

      {/* One row per weekday, Sunday first */}
      {DAY_LABELS.flatMap((label, d) => [
        <span
          key={`d-${d}`}
          className="font-mono text-[9px] text-on-surface-variant/30 pr-2 leading-none"
        >
          {label}
        </span>,
        ...weeks.map((week) => {
          const cell = week[d];
          if (cell.future) return <span key={cell.date} />;
          return (
            <span
              key={cell.date}
              title={`${shortDate(cell.date)}: ${dayLog(cell)}`}
              onMouseEnter={() => onFocus(cell)}
              className={`${cell.events.length ? LIT : ""} block justify-self-center w-full max-w-[22px] aspect-square rounded-[2px] md:rounded-[3px] transition-opacity duration-200 hover:opacity-70`}
              style={{
                background: LEVEL_FILL[level(cell.count)],
                // Days with upstream work are lit (see LIT); the fill still
                // shows how busy the day was overall.
                boxShadow: cell.events.length
                  ? undefined
                  : `inset 0 0 0 0.5px ${pc(cell.count ? 30 : 4)}`,
              }}
            />
          );
        }),
      ])}
    </div>
  );
}

function Legend() {
  return (
    <div className="flex items-center gap-1.5 font-mono text-[9px] text-on-surface-variant/40 uppercase tracking-wider shrink-0">
      <span>less</span>
      {LEVEL_FILL.map((fill, l) => (
        <span
          key={l}
          className="w-2.5 h-2.5 rounded-[3px] border border-outline-variant/10"
          style={{ background: fill }}
        />
      ))}
      <span>more</span>
      <span className="w-px h-2.5 bg-outline-variant/20 mx-1.5" />
      <span
        className={`${LIT} w-2.5 h-2.5 rounded-[3px]`}
        style={{ background: pc(42) }}
      />
      <span className="text-on-surface/60">open source</span>
    </div>
  );
}

function LiveDot({ stale }: { stale: string[] }) {
  return stale.length === 0 ? (
    <span
      className="relative flex h-1.5 w-1.5"
      title="Live from the GitHub API and GitLab, refreshed daily"
    >
      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-60" />
      <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-green-400" />
    </span>
  ) : (
    <span
      className="flex items-center gap-1.5"
      title={`Showing the last saved snapshot for: ${stale.join(", ")}`}
    >
      <span className="font-mono text-[8px] uppercase tracking-wider text-on-surface-variant/35">
        cached
      </span>
      <span className="inline-flex rounded-full h-1.5 w-1.5 bg-on-surface-variant/25" />
    </span>
  );
}

/** Which host a row came from; muted like the repo text beside it. */
function HostMark({ host }: { host: "github" | "gitlab" }) {
  const Icon = host === "gitlab" ? SiGitlab : SiGithub;
  return (
    <Icon
      aria-hidden
      title={host === "gitlab" ? "GitLab" : "GitHub"}
      className="w-2.5 h-2.5 shrink-0 text-on-surface-variant/40"
    />
  );
}

/* ── PR rows ── */

function PRRow({ pr }: { pr: OssPR }) {
  return (
    <a
      href={pr.url}
      target="_blank"
      rel="noopener noreferrer"
      title={pr.title}
      className="group block py-2 px-3 -mx-3 rounded-lg hover:bg-primary/[0.06] focus-visible:bg-primary/[0.06] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/30 transition-colors duration-300"
    >
      <span className="flex items-baseline gap-2">
        <span className="font-mono text-[11px] text-primary/60 group-hover:text-primary shrink-0 transition-colors duration-300">
          {/* the sigil and number from the ref contributions.ts builds, so
              the !/# rule lives in one place: "cli!4875" → "!4875" */}
          {pr.ref.slice(pr.ref.search(/[#!]\d+$/))}
        </span>
        <span className="font-mono text-[11px] text-on-surface/70 group-hover:text-on-surface truncate transition-colors duration-300">
          {pr.repo}
        </span>
        <HostMark host={pr.host} />
        <span className="grow" />
        <span className="font-mono text-[10px] text-on-surface-variant/35 shrink-0 tabular-nums">
          {shortDate(pr.date)}
        </span>
      </span>
      <span className="block font-body text-[13px] text-on-surface-variant/50 group-hover:text-on-surface-variant/75 truncate mt-0.5 transition-colors duration-300">
        {pr.title}
      </span>
    </a>
  );
}

/* ── Section ── */

/**
 * Presentational only: data is fetched on the server (lib/contributions.ts) and
 * passed in, so the numbers are in the server-rendered HTML and nothing shifts
 * when the section scrolls into view.
 */
export default function OpenSource({ activity }: { activity: OssActivity }) {
  const [focused, setFocused] = useState<DayCell | null>(null);
  const {
    stats,
    mergedByRepo,
    merged,
    inReview,
    weeks,
    live,
    calendarLive,
    gitlabLive,
    totalContributions,
    gitlabContributions,
  } = activity;
  const stale = [
    !live && "GitHub lists",
    !calendarLive && "GitHub calendar",
    !gitlabLive && "GitLab",
  ].filter((l): l is string => !!l);
  const topRepos = mergedByRepo.slice(0, REPO_ROWS);
  const moreRepos = mergedByRepo.length - topRepos.length;
  const repoTotal = mergedByRepo.reduce((n, r) => n + r.count, 0) || 1;
  const moreCount = mergedByRepo
    .slice(REPO_ROWS)
    .reduce((n, r) => n + r.count, 0);
  const upstreamDays = weeks.flat().filter((c) => c.events.length > 0).length;

  const statTiles = [
    { value: stats.merged, label: "PRs merged" },
    { value: stats.reviewed, label: "PRs reviewed" },
    { value: stats.repos, label: "repositories" },
    { value: stats.issues, label: "issues filed" },
  ];

  return (
    <section id="open-source" className="relative py-24 overflow-hidden">
      {/* Decorative elements */}
      <div className="absolute top-[15%] left-[-8%] w-[500px] h-[500px] bg-primary/[0.025] blur-[160px] rounded-full pointer-events-none" />
      <div className="absolute bottom-[5%] right-[-6%] w-[400px] h-[400px] bg-primary/[0.02] blur-[120px] rounded-full pointer-events-none" />

      <div className="px-6 md:px-16 lg:px-24">
        {/* Section header */}
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-100px" }}
          transition={{ duration: 0.7, ease }}
          className="mb-14"
        >
          <div className="inline-flex items-center gap-2 px-3 py-1 mb-4 bg-surface-container-high/50 rounded-md border border-outline-variant/10">
            <span className="w-1 h-1 rounded-full bg-primary" />
            <span className="font-mono text-[10px] tracking-[0.12em] text-primary uppercase">
              git log --since=6.months
            </span>
          </div>
          <h2 className="text-4xl md:text-5xl font-display font-extrabold tracking-[-0.04em] text-on-surface">
            Open Source
          </h2>
          <p className="mt-3 text-on-surface-variant/50 font-body text-lg max-w-2xl">
            Six months on GitHub and GitLab, with the{" "}
            <span className="text-on-surface/85">
              days I shipped to open source
            </span>{" "}
            ringed. Every pull and merge request below went into a project other
            people maintain.
          </p>
        </motion.div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          {/* Heatmap */}
          <motion.div
            {...reveal}
            transition={{ delay: 0.1, duration: 0.7, ease }}
            className="md:col-span-12 xl:col-span-8 relative bg-surface-container-low/50 backdrop-blur-xl rounded-xl border border-outline-variant/8 overflow-hidden hover:border-primary/20 transition-colors duration-300"
          >
            <div className="h-[2px] bg-gradient-to-r from-primary/40 via-primary/10 to-transparent" />
            <div className="p-6 md:p-7">
              <div className="flex justify-between items-center mb-5">
                <span className="font-mono text-[10px] tracking-[0.2em] text-on-surface-variant/60 uppercase">
                  Coding_Activity
                  <span className="ml-2 tracking-normal normal-case text-on-surface-variant/35">
                    {totalContributions + gitlabContributions} contributions
                    <span className="text-on-surface-variant/20"> · </span>
                    <span className="text-on-surface/60">
                      {upstreamDays} open-source days
                    </span>
                  </span>
                </span>
                <div className="flex items-center gap-2">
                  <a
                    href={`https://github.com/${GITHUB_USERNAME}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`GitHub profile @${GITHUB_USERNAME}`}
                    className="hidden sm:inline font-mono text-[9px] text-primary/40 hover:text-primary focus-visible:text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/40 rounded transition-colors duration-300"
                  >
                    @{GITHUB_USERNAME}
                  </a>
                  <a
                    href={`https://gitlab.com/${GITLAB_USERNAME}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="GitLab profile"
                    className="hidden sm:inline text-primary/40 hover:text-primary focus-visible:text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/40 rounded transition-colors duration-300"
                  >
                    <SiGitlab aria-hidden className="w-2.5 h-2.5" />
                  </a>
                  <LiveDot stale={stale} />
                </div>
              </div>

              <Heatmap weeks={weeks} onFocus={setFocused} />

              {/* Readout: the hovered day, terminal style */}
              <div className="mt-4 pt-3 border-t border-outline-variant/8 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p
                  className="font-mono text-[11px] text-on-surface-variant/45 min-h-[1.5em] truncate"
                  aria-live="polite"
                >
                  <span className="text-green-400/70 select-none">❯ </span>
                  {focused ? (
                    <>
                      <span className="text-primary/80">
                        {shortDate(focused.date)}
                      </span>
                      <span className="text-on-surface-variant/30"> · </span>
                      {dayLog(focused)}
                    </>
                  ) : (
                    <span className="text-on-surface-variant/35">
                      hover a day to read its log
                    </span>
                  )}
                </p>
                <Legend />
              </div>
            </div>
          </motion.div>

          {/* Stats + org split */}
          <motion.div
            {...reveal}
            transition={{ delay: 0.2, duration: 0.7, ease }}
            className="md:col-span-12 xl:col-span-4 relative bg-surface-container-low/50 backdrop-blur-xl rounded-xl border border-outline-variant/8 overflow-hidden hover:border-primary/20 transition-colors duration-300"
          >
            <div className="h-[2px] bg-gradient-to-r from-primary/30 via-primary/8 to-transparent" />
            <div className="p-6 md:p-7 h-full flex flex-col">
              <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-2 gap-x-4 gap-y-5">
                {statTiles.map((s, i) => (
                  <div key={s.label}>
                    <span
                      className={`font-display text-4xl font-black tracking-tighter tabular-nums ${
                        i === 0 ? "text-gradient-primary" : "text-on-surface/80"
                      }`}
                    >
                      {s.value}
                    </span>
                    <p className="font-mono text-[9px] text-on-surface-variant/40 mt-1 tracking-wider uppercase">
                      {s.label}
                    </p>
                  </div>
                ))}
              </div>

              {/* Fills the rest of the card: on desktop the heatmap sets the
                  row height, and the rows spread to meet it. */}
              <div className="mt-5 pt-4 border-t border-outline-variant/8 flex-1 flex flex-col">
                <p className="font-mono text-[9px] text-on-surface-variant/40 uppercase tracking-wider mb-3">
                  Merged into
                </p>
                {/* One full-width bar split by share. Per-repo bars scaled to
                    the largest repo left the 1s and 2s as specks beside one long
                    bar; a share bar always fills the line and still shows every
                    repo. Each row's swatch matches its segment. */}
                <div className="flex h-2 gap-[2px] rounded-full overflow-hidden mb-4">
                  {topRepos.map((r, i) => (
                    <motion.span
                      key={`${r.host}:${r.repo}`}
                      initial={{ scaleX: 0 }}
                      whileInView={{ scaleX: 1 }}
                      viewport={{ once: true }}
                      transition={{
                        delay: 0.5 + i * 0.08,
                        duration: 0.7,
                        ease,
                      }}
                      className="block h-full origin-left"
                      style={{
                        flexGrow: r.count,
                        flexBasis: 0,
                        background: SHARE_FILL[i],
                      }}
                    />
                  ))}
                  {moreCount > 0 && (
                    <span
                      className="block h-full"
                      style={{
                        flexGrow: moreCount,
                        flexBasis: 0,
                        background: MORE_FILL,
                      }}
                    />
                  )}
                </div>
                <ul className="flex-1 flex flex-col justify-between gap-2">
                  {topRepos.map((r, i) => {
                    const slash = r.repo.lastIndexOf("/");
                    const owner = r.repo.slice(0, slash);
                    const name = r.repo.slice(slash + 1);
                    return (
                      <li
                        key={`${r.host}:${r.repo}`}
                        title={`${r.repo}: ${r.count} merged`}
                        className="grid grid-cols-[0.5rem_minmax(0,1fr)_auto] items-center gap-2.5 font-mono text-[10px] leading-[14px]"
                      >
                        <span
                          className="h-2 w-2 rounded-[2px]"
                          style={{ background: SHARE_FILL[i] }}
                        />
                        <span className="flex items-center gap-1.5 min-w-0 text-on-surface-variant/40">
                          <HostMark host={r.host} />
                          <span className="truncate">
                            {owner}/
                            <span className="text-on-surface/80">{name}</span>
                          </span>
                        </span>
                        <span className="text-right tabular-nums text-on-surface-variant/60">
                          {r.count}
                          <span className="ml-2 inline-block w-7 text-on-surface-variant/30">
                            {Math.round((r.count / repoTotal) * 100)}%
                          </span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
                {moreRepos > 0 && (
                  <p className="mt-3 font-mono text-[9px] text-on-surface-variant/35">
                    +{moreRepos} more
                  </p>
                )}
              </div>
            </div>
          </motion.div>

          {/* Pull request log */}
          <motion.div
            {...reveal}
            transition={{ delay: 0.3, duration: 0.7, ease }}
            className="md:col-span-12 relative bg-surface-container-low/50 backdrop-blur-xl rounded-xl border border-outline-variant/8 overflow-hidden hover:border-primary/20 transition-colors duration-300"
          >
            <div className="h-[2px] bg-gradient-to-r from-primary/30 via-primary/8 to-transparent" />
            <div className="p-6 md:p-7 grid grid-cols-1 lg:grid-cols-12 gap-8">
              <div className="lg:col-span-7 min-w-0">
                <div className="flex items-center gap-2 mb-3">
                  <span className="px-2 py-0.5 rounded bg-primary/10 border border-primary/15 font-mono text-[9px] text-primary uppercase tracking-widest">
                    merged
                  </span>
                  <span className="font-mono text-[10px] text-on-surface-variant/40">
                    latest {Math.min(6, merged.length)} of {merged.length}
                  </span>
                </div>
                <div className="space-y-px">
                  {merged.slice(0, 6).map((pr) => (
                    <PRRow key={pr.url} pr={pr} />
                  ))}
                </div>
              </div>

              <div className="lg:col-span-5 min-w-0 lg:pl-8 lg:border-l border-outline-variant/8">
                <div className="flex items-center gap-2 mb-3">
                  <span className="px-2 py-0.5 rounded bg-surface-container-highest/40 border border-outline-variant/20 font-mono text-[9px] text-on-surface-variant/60 uppercase tracking-widest">
                    in review
                  </span>
                  <span className="font-mono text-[10px] text-on-surface-variant/40">
                    {inReview.length} open
                  </span>
                </div>
                <div className="space-y-px">
                  {inReview.slice(0, 5).map((pr) => (
                    <PRRow key={pr.url} pr={pr} />
                  ))}
                  {inReview.length === 0 && (
                    <p className="font-mono text-[11px] text-on-surface-variant/35 py-2">
                      nothing waiting on a maintainer
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap gap-x-5 gap-y-2 mt-5">
                  <a
                    href={ALL_PRS_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-primary/60 hover:text-primary focus-visible:text-primary focus-visible:outline-none transition-colors duration-300"
                  >
                    all pull requests
                    <span className="material-symbols-outlined text-sm! leading-none! -translate-y-px group-hover:translate-x-0.5 transition-transform duration-300">
                      arrow_forward
                    </span>
                  </a>
                  <a
                    href={ALL_MRS_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-primary/60 hover:text-primary focus-visible:text-primary focus-visible:outline-none transition-colors duration-300"
                  >
                    all merge requests
                    <span className="material-symbols-outlined text-sm! leading-none! -translate-y-px group-hover:translate-x-0.5 transition-transform duration-300">
                      arrow_forward
                    </span>
                  </a>
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
