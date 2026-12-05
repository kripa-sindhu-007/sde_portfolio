"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { motion } from "motion/react";
import type { Journey } from "@/lib/github";

const GITHUB_USERNAME = "kripa-sindhu-007";

/** Simple original silhouettes rather than the trademarked emblems. */
function JokerMark() {
  return (
    <svg viewBox="0 0 24 24" className="w-[15px] h-[15px] shrink-0" aria-hidden="true">
      <path
        d="M4.2 9.5C3 7.6 3.4 5 5.2 3.8c-.3 1.7.4 3 1.6 3.8M19.8 9.5c1.2-1.9.8-4.5-1-5.7.3 1.7-.4 3-1.6 3.8"
        className="stroke-green-400/70"
        strokeWidth="1.4"
        fill="none"
        strokeLinecap="round"
      />
      <circle cx="12" cy="13" r="7" className="stroke-on-surface-variant/45" strokeWidth="1.3" fill="none" />
      <circle cx="9.4" cy="11.6" r="1" className="fill-on-surface-variant/60" />
      <circle cx="14.6" cy="11.6" r="1" className="fill-on-surface-variant/60" />
      <path
        d="M8 15c1 2 2.4 3 4 3s3-1 4-3"
        className="stroke-error/70"
        strokeWidth="1.5"
        fill="none"
        strokeLinecap="round"
      />
    </svg>
  );
}

function BatMark() {
  return (
    <svg viewBox="0 0 48 22" className="w-[21px] h-[10px] shrink-0" aria-hidden="true">
      <path
        className="fill-on-surface/55"
        d="M24 3c1.1 0 1.9 1.3 2.2 2.8.6-.5 1.3-.8 2.1-.8 1.6 0 2.9 1.1 3.4 2.6C33.3 5.6 35.4 4.2 37.9 4.2c2.5 0 4.7 1.2 6.3 3-1.4-.4-2.8.1-3.7 1.1-1 1.3-.9 3.1-.2 4.8-2.3-1.5-5.3-2-8.2-1.1-2.4.7-4.3 2.2-5.5 4.2L24 19l-2.6-2.8c-1.2-2-3.1-3.5-5.5-4.2-2.9-.9-5.9-.4-8.2 1.1.7-1.7.8-3.5-.2-4.8-.9-1-2.3-1.5-3.7-1.1 1.6-1.8 3.8-3 6.3-3 2.5 0 4.6 1.4 6.2 3.4C16.8 6.1 18.1 5 19.7 5c.8 0 1.5.3 2.1.8C22.1 4.3 22.9 3 24 3z"
      />
    </svg>
  );
}

type Snippet = {
  lang: string;
  file: string;
  code: string[];
  /** the reading — the reason the snippet is that snippet */
  note: string;
  mark?: "joker" | "bat";
};

/**
 * One idiom per language, rotating on a two-hour slot. Each is real, idiomatic
 * code for its language and each means something; the comment is the reading.
 */
const SNIPPETS: Snippet[] = [
  {
    lang: "go",
    file: "debt.go",
    code: [
      "func run() {",
      "    defer settle(debt)",
      '    panic("plans change")',
      "}",
    ],
    note: "deferred is not cancelled — it still runs on the way out",
  },
  {
    lang: "typescript",
    file: "excuses.ts",
    code: [
      "function noExcuse(reason: never): never {",
      "  throw new Error(`unhandled: ${reason}`)",
      "}",
    ],
    note: "the case you skipped is the one that ships",
  },
  {
    lang: "react",
    file: "reset.tsx",
    code: ["<Self key={lesson} />"],
    note: "some things restart cleaner than they repair",
  },
  {
    lang: "angular",
    file: "effort.ts",
    code: [
      "effort = signal(0);",
      "outcome = computed(() => this.effort() ** 2);",
    ],
    note: "outcome is derived, never assigned",
  },
  {
    lang: "javascript",
    file: "worth.js",
    code: [
      "Object.groupBy(work, w =>",
      '  w.paid ? "yes" : "never"',
      ")",
    ],
    note: "if you're good at something, never do it for free",
    mark: "joker",
  },
  {
    lang: "python",
    file: "brave.py",
    code: [
      "match odds:",
      '    case "against": go()',
      "    case _: go()",
    ],
    note: "men are brave",
    mark: "bat",
  },
];

const SLOT_MS = 2 * 60 * 60 * 1000;

/**
 * A clock read during render would disagree with the server-rendered HTML and
 * trip hydration; useSyncExternalStore is the sanctioned way to read changing
 * external state, and it keeps the rotation out of an effect (this repo lints
 * setState-in-effect as an error).
 */
function subscribeToSlot(onChange: () => void) {
  const id = setInterval(onChange, 60_000);
  return () => clearInterval(id);
}
const currentSlot = () => Math.floor(Date.now() / SLOT_MS) % SNIPPETS.length;
/** The server has no meaningful clock for this; the client corrects on hydrate. */
const serverSlot = () => 0;

/** The cursor is the only thing that moves now; the quotes are always whole. */
function Cursor() {
  const [on, setOn] = useState(true);
  useEffect(() => {
    const id = setInterval(() => setOn((v) => !v), 530);
    return () => clearInterval(id);
  }, []);
  return (
    <span
      className={`inline-block w-[5px] h-[13px] bg-primary/70 align-middle ${
        on ? "opacity-100" : "opacity-0"
      }`}
    />
  );
}

const fadeIn = {
  hidden: { opacity: 0, scale: 0.95 },
  show: {
    opacity: 1,
    scale: 1,
    transition: { duration: 1.2, ease: [0.22, 1, 0.36, 1] as const },
  },
} as const;

/**
 * z-20 because the hero's <h1> sits at z-10 and its box overlaps this card:
 * without it the h1 wins the hit test and the left half of every row is dead.
 * The container stays pointer-events-none, so only the links themselves take
 * clicks and everything behind the card is still reachable.
 *
 * Presentational only: the journey is resolved on the server (lib/github.ts)
 * and the counts come from lib/contributions.ts, so nothing here calls GitHub
 * and nothing arrives late to shift the layout.
 */
export default function HeroCards({
  journey,
  merged,
  repos,
}: {
  journey: Journey;
  /** upstream PRs merged in the Open Source section's six-month window */
  merged: number;
  repos: number;
}) {
  const slot = useSyncExternalStore(subscribeToSlot, currentSlot, serverSlot);
  const snippet = SNIPPETS[slot];
  const last = journey.steps.length - 1;

  return (
    <motion.div
      variants={{ hidden: {}, show: { transition: { staggerChildren: 0.15, delayChildren: 0.8 } } }}
      initial="hidden"
      animate="show"
      className="relative z-20 mt-16 lg:mt-0 lg:absolute lg:right-12 xl:right-20 lg:top-1/2 lg:-translate-y-1/2 w-full lg:w-[400px] xl:w-[440px] space-y-3 pointer-events-none"
    >
      {/* OpenFeature path card */}
      <motion.div
        variants={fadeIn}
        className="animate-float bg-surface-container-low/40 backdrop-blur-2xl p-6 rounded-xl border border-outline-variant/8 shadow-[0_8px_60px_rgba(0,0,0,0.5)]"
      >
        {/* Header */}
        <div className="flex justify-between items-center mb-5">
          <div className="flex items-center gap-2.5">
            <div className="w-5 h-5 rounded bg-primary/10 flex items-center justify-center">
              <span className="material-symbols-outlined text-primary text-[14px]!" aria-hidden="true">
                route
              </span>
            </div>
            <span className="font-mono text-[10px] tracking-[0.2em] text-on-surface-variant/60 uppercase">
              OpenFeature_Path
            </span>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={`https://github.com/${GITHUB_USERNAME}`}
              target="_blank"
              rel="noopener noreferrer"
              className="pointer-events-auto font-mono text-[9px] text-primary/40 hover:text-primary focus-visible:text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/40 rounded transition-colors duration-300"
            >
              @{GITHUB_USERNAME}
            </a>
            {journey.live ? (
              <span className="relative flex h-1.5 w-1.5" title="Checked against GitHub daily">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-60" />
                <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-green-400" />
              </span>
            ) : (
              <span
                className="flex items-center gap-1.5"
                title="GitHub could not be reached; showing the settled steps only"
              >
                <span className="font-mono text-[8px] uppercase tracking-wider text-on-surface-variant/35">
                  cached
                </span>
                <span className="inline-flex rounded-full h-1.5 w-1.5 bg-on-surface-variant/25" />
              </span>
            )}
          </div>
        </div>

        <p className="font-mono text-[9px] leading-relaxed text-on-surface-variant/40 mb-5">
          From outside contributor to inside the project. Each step links to its public record.
        </p>

        {/* Timeline: the newest step is lit, like open-source days in the heatmap */}
        <ol className="relative pl-6 space-y-5">
          <span
            aria-hidden="true"
            className="absolute left-[5px] top-2 bottom-2 w-px bg-gradient-to-b from-primary/15 to-primary/45"
          />
          {journey.steps.map((step, i) => (
            <li key={step.role} className="relative">
              <span
                aria-hidden="true"
                className={`absolute -left-6 top-[5px] w-[11px] h-[11px] rounded-full ${
                  i === last
                    ? "bg-primary ring-[1.5px] ring-on-surface/75 shadow-[0_0_12px_color-mix(in_srgb,var(--color-primary)_65%,transparent)]"
                    : "bg-primary/35 border border-primary/40"
                }`}
              />
              <div className="flex items-baseline justify-between gap-3">
                <span
                  className={`font-headline text-[15px] font-semibold tracking-tight ${
                    i === last ? "text-on-surface" : "text-on-surface/70"
                  }`}
                >
                  {step.role}
                </span>
                <span className="font-mono text-[9px] text-on-surface-variant/40 tabular-nums shrink-0">
                  {step.date}
                </span>
              </div>
              <p className="font-mono text-[9px] leading-relaxed text-on-surface-variant/45 mt-0.5">
                {step.detail}
              </p>
              <a
                href={step.proof.url}
                target="_blank"
                rel="noopener noreferrer"
                className="pointer-events-auto inline-flex items-center gap-1 mt-1 font-mono text-[9px] text-primary/50 hover:text-primary focus-visible:text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/30 rounded transition-colors duration-300"
              >
                {step.proof.label}
                <span className="material-symbols-outlined text-[11px]!" aria-hidden="true">
                  arrow_outward
                </span>
              </a>
            </li>
          ))}
        </ol>

        <a
          href="#open-source"
          className="pointer-events-auto group flex items-center justify-between mt-5 pt-3 border-t border-outline-variant/8 font-mono text-[9px] text-on-surface-variant/45 hover:text-on-surface-variant/80 focus-visible:text-on-surface-variant/80 focus-visible:outline-none transition-colors duration-300"
        >
          <span>
            last 6 months: <span className="text-primary/70">{merged} PRs merged</span> upstream across{" "}
            {repos} repositories
          </span>
          <span className="material-symbols-outlined text-[13px]! group-hover:translate-x-0.5 transition-transform duration-300" aria-hidden="true">
            arrow_forward
          </span>
        </a>
      </motion.div>

      {/* Terminal card — one language idiom, rotating every two hours */}
      <motion.div
        variants={fadeIn}
        className="animate-float-delayed bg-surface-container-lowest/50 backdrop-blur-xl rounded-xl border border-outline-variant/8 ml-0 lg:ml-6 overflow-hidden shadow-[0_4px_40px_rgba(0,0,0,0.3)]"
      >
        {/* Title bar */}
        <div className="flex items-center justify-between px-4 py-2.5 bg-surface-container-high/40 border-b border-outline-variant/8">
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-error/60" />
            <span className="w-2.5 h-2.5 rounded-full bg-tertiary/50" />
            <span className="w-2.5 h-2.5 rounded-full bg-green-400/50" />
          </div>
          <span className="font-mono text-[9px] text-on-surface-variant/30 tracking-wider">
            ~/{snippet.lang}/{snippet.file}
          </span>
          <span className="font-mono text-[9px] text-on-surface-variant/20">
            {snippet.lang}
          </span>
        </div>
        {/* Height follows the content: nothing here can grow at runtime, so a
            fixed box would only invent a way to clip. */}
        <div className="px-4 py-3.5 space-y-2.5 min-h-[150px]">
          <div className="flex items-start gap-0">
            <span className="font-mono text-[11px] text-green-400/70 shrink-0 select-none">
              ❯{" "}
            </span>
            <span className="font-mono text-[11px] text-primary/80">
              cat {snippet.file}
            </span>
          </div>

          <div className="pl-3.5 space-y-0.5">
            {snippet.code.map((line) => (
              <div
                key={line}
                className={`font-mono text-[11px] leading-relaxed whitespace-pre ${
                  line.trimStart().startsWith("//") || line.trimStart().startsWith("#")
                    ? "text-on-surface-variant/35"
                    : "text-on-surface-variant/70"
                }`}
              >
                {line}
              </div>
            ))}
          </div>

          <div className="flex items-center gap-2 pl-3.5">
            {snippet.mark && (
              <span className="w-6 flex justify-center shrink-0">
                {snippet.mark === "joker" ? <JokerMark /> : <BatMark />}
              </span>
            )}
            <p className="font-mono text-[10px] leading-relaxed text-on-surface-variant/35">
              {snippet.mark ? "" : "# "}
              {snippet.note}
            </p>
          </div>

          <div className="flex items-center gap-0 pt-0.5">
            <span className="font-mono text-[11px] text-green-400/70 shrink-0 select-none">
              ❯{" "}
            </span>
            <Cursor />
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
