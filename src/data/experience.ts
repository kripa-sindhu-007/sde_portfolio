export interface Experience {
  id: string;
  role: string;
  company: string;
  location: string;
  period: string;
  startDate?: string;
  status: "active" | "completed";
  /** optional: leave it out when the bullets already say it */
  description?: string;
  /** optional: titles held at this company, oldest first, when there was a promotion */
  progression?: { title: string; date: string }[];
  bullets: string[];
  techStack: string[];
  icon: string;
}

export const experiences: Experience[] = [
  {
    id: "beatroute",
    role: "Software Engineer (L1)",
    company: "BeatRoute Innovation",
    location: "Gurugram, India",
    period: "May 2025 — Present",
    startDate: "2025-05-01",
    status: "active",
    progression: [
      { title: "Graduate Engineer Trainee", date: "May 2025" },
      { title: "Software Engineer (L1)", date: "May 2026" },
    ],
    description:
      "Software engineer on a multi-tenant field-sales SaaS platform, building dbt pipelines, a Cube.js semantic layer and Node.js integration services, alongside the Angular web portal and PWA.",
    // Backend first. Every bullet is drawn from merge requests I authored in the
    // company GitLab (checked 2026-12-05); public-safe, no customer names.
    bullets: [
      "Built an incremental dbt model on PostgreSQL that pre-aggregates field-visit activity per user, day and customer sub-type, with per-tenant schemas, a batched backfill mode and config-declared indexes",
      "Added four Cube.js cubes for expense-claim reporting and visit breakdowns by customer attribute, checking their totals against raw PostgreSQL queries before release",
      "Reworked Cube.js schema versioning so a newly created survey form compiles into its tenant's model in about 30 seconds instead of up to 3 hours, and extended scheduled pre-aggregation refresh to every tenant",
      "Wrote member descriptions across 54 Cube.js cube files so an LLM text-to-SQL copilot picks the right measures and dimensions",
      "Fixed data-correctness bugs in a dynamically generated survey-response cube (date parsing, numeric answers as dimensions, set / not-set filters), returned proper 401/503 auth errors, and pinned the Cube and Cube Store images",
      "Replaced single-field customer suggestions in a Node.js/TypeScript accounting-software integration with strict multi-field matching scoped to the distributor, recording whether each mapping was suggested or manual",
      "Changed invoice syncing to reprocess only the affected customers and items instead of resetting whole collections, and added a per-company invoice backup window covered by Jest tests",
      "On the frontend, added a per-session request queue for report-builder dashboard cards so heavy dashboards stop overloading the analytics backend",
    ],
    techStack: [
      "dbt",
      "PostgreSQL",
      "Cube.js",
      "Node.js",
      "TypeScript",
      "MongoDB",
      "Docker",
      "Angular",
    ],
    icon: "work",
  },
  {
    id: "iiitg",
    role: "B.Tech in Computer Science & Engineering",
    company: "IIIT Guwahati",
    location: "Assam, India",
    period: "Dec 2021 — Apr 2025",
    status: "completed",
    bullets: [
      "Qualified GATE (Computer Science) in 2024 and 2025",
      "Knight on LeetCode (contest rating 1850+); 1,000+ DSA problems solved",
      "Co-authored EV-GREEN, a MILP + graph-heuristic framework for electric-vehicle eco-routing, in Computing (Springer Nature), Vol. 108, 2026",
    ],
    // Left empty on purpose: the Go/Redis/Docker projects date from 2026,
    // after graduation, so listing them here would misdate them.
    techStack: [],
    icon: "school",
  },
];
