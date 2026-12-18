import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { isArcadeEdition } from "../../server/lib/deployment";
import { OpenWorldShell } from "./open-world-shell";
import { GAME } from "../../src/lib/lore/names";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: `The Forgotten Shore | ${GAME.title} Open World`,
  description: "Explore The Forgotten Shore: an island of olive groves, a ruined Veilkeeper Shrine, a watchtower and a hidden sea cave.",
  robots: { index: false, follow: false },
};

export default function OpenWorldPage() {
  // FARSHORE ARCADE has the trials alone: the open world is not part of it.
  if (isArcadeEdition()) redirect("/");
  return <OpenWorldShell />;
}
