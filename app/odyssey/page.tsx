import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { isArcadeEdition } from "../../server/lib/deployment";
import { OdysseyShell } from "./odyssey-shell";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "The Odyssey | FARSHORE: The Journey Home",
  description: "The story campaign: a storm, a wreck, a strange shore, and a scattered crew to bring home.",
  robots: { index: false, follow: false },
};

export default function OdysseyPage() {
  // FARSHORE ARCADE has the trials alone: the campaign is not part of it.
  if (isArcadeEdition()) redirect("/");
  return <OdysseyShell />;
}
