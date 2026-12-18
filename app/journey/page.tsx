import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { isArcadeEdition } from "../../server/lib/deployment";
import { JourneyShell } from "./journey-shell";
import { GAME } from "../../src/lib/lore/names";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: `The Journey | ${GAME.full}`,
  description: "The story campaign: a storm, a wreck, a strange shore, and a scattered crew to gather.",
  robots: { index: false, follow: false },
};

export default function JourneyPage() {
  // FARSHORE ARCADE has the trials alone: the campaign is not part of it.
  if (isArcadeEdition()) redirect("/");
  return <JourneyShell />;
}
