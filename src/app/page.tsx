import Navbar from "@/components/layout/Navbar";
import Hero from "@/components/sections/Hero";
import { getJourney } from "@/lib/github";
import { getOssActivity } from "@/lib/contributions";
import Projects from "@/components/sections/Projects";
import OpenSource from "@/components/sections/OpenSource";
import Experience from "@/components/sections/Experience";
import Publications from "@/components/sections/Publications";
import Writing from "@/components/sections/Writing";
import Skills from "@/components/sections/Skills";
import Achievements from "@/components/sections/Achievements";
import Contact from "@/components/sections/Contact";
import BinaryTorch from "@/components/ui/BinaryTorch";
import BootScreen from "@/components/ui/BootScreen";
import ContextMenu from "@/components/ui/ContextMenu";
import ScrollBottom from "@/components/ui/ScrollBottom";
import type { Metadata } from "next";
import { SITE_URL } from "@/lib/site";
import { JsonLd } from "@/components/JsonLd";
import { homepageSchema } from "@/lib/schema";

// Declared on the page rather than the root layout: a canonical in the layout is
// inherited, so any future route that forgot to set its own would claim to be
// the homepage.
export const metadata: Metadata = {
  alternates: { canonical: SITE_URL },
};

export default async function Home() {
  // fetched here rather than in the browser: one pair of calls per
  // revalidation instead of two per visitor against a 60/hour IP limit
  const [journey, activity] = await Promise.all([getJourney(), getOssActivity()]);
  // repositories the merged PRs landed in, not every repo touched by a review or issue
  const mergedRepos = new Set(activity.merged.map((pr) => `${pr.host}:${pr.repo}`)).size;

  return (
    <div className="noise-overlay relative">
      <JsonLd data={homepageSchema()} />
      <BootScreen />
      <ContextMenu />
      <BinaryTorch />
      <Navbar />
      <main className="pt-16 min-h-screen relative z-[3]">
        <Hero journey={journey} merged={activity.stats.merged} repos={mergedRepos} />
        <Projects />
        <OpenSource activity={activity} />
        <Writing />
        <Experience />
        <Publications />
        <Skills />
        <Achievements />
        <Contact />
      </main>
      <ScrollBottom />
    </div>
  );
}
