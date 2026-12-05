// Server-only by construction: this module is imported from a server component
// and uses fetch caching that has no meaning in the browser.

const DAY = 60 * 60 * 24;

export type JourneyStep = {
  role: string;
  /** one line on what the step was */
  detail: string;
  /** display date, e.g. "7 Sep 2026" */
  date: string;
  /** the public record that proves it */
  proof: { label: string; url: string };
};

export type Journey = {
  steps: JourneyStep[];
  /** false when the approver check could not reach GitHub */
  live: boolean;
};

/**
 * The OpenFeature path, step by step, each linked to its public record.
 *
 * The first two steps are settled history, so they are written down rather than
 * fetched. The approver step is the only one that can still change: it appears
 * once the nomination PR merges, and not a day before. Until then the card ends
 * at "Member" — no "nominated" or "pending" label, which would get ahead of the
 * maintainers' vote.
 */
const SETTLED: JourneyStep[] = [
  {
    role: "Contributor",
    detail: "first pull request merged into go-sdk",
    date: "7 Sep 2026",
    proof: {
      label: "go-sdk #573",
      url: "https://github.com/open-feature/go-sdk/pull/573",
    },
  },
  {
    role: "Member",
    detail: "joined the OpenFeature GitHub organisation",
    date: "25 Sep 2026",
    proof: {
      label: "community #579",
      url: "https://github.com/open-feature/community/pull/579",
    },
  },
];

const APPROVER_PR = { repo: "open-feature/community", number: 592 };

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

/** ISO timestamp to "4 Dec 2026", in UTC so server and build agree. */
function displayDate(iso: string): string {
  const d = new Date(iso);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/**
 * One unauthenticated call per day, well inside the 60/hour limit. If GitHub
 * refuses, the step is left out: a failed check must never promote anyone.
 */
async function approverMergedAt(): Promise<{
  mergedAt: string | null;
  ok: boolean;
}> {
  try {
    const res = await fetch(
      `https://api.github.com/repos/${APPROVER_PR.repo}/pulls/${APPROVER_PR.number}`,
      { next: { revalidate: DAY } },
    );
    if (!res.ok) return { mergedAt: null, ok: false };
    const pr = (await res.json()) as { merged_at: string | null };
    return { mergedAt: pr.merged_at, ok: true };
  } catch {
    return { mergedAt: null, ok: false };
  }
}

export async function getJourney(): Promise<Journey> {
  const { mergedAt, ok } = await approverMergedAt();
  const steps = [...SETTLED];
  if (mergedAt) {
    steps.push({
      role: "Approver",
      detail: "reviews and approves pull requests to go-sdk",
      date: displayDate(mergedAt),
      proof: {
        label: `community #${APPROVER_PR.number}`,
        url: `https://github.com/${APPROVER_PR.repo}/pull/${APPROVER_PR.number}`,
      },
    });
  }
  return { steps, live: ok };
}
