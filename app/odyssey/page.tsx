import type { Metadata } from "next";
import { OdysseyShell } from "./odyssey-shell";

export const metadata: Metadata = {
  title: "The Odyssey | FARSHORE: The Journey Home",
  description: "The story campaign: a storm, a wreck, a strange shore, and a scattered crew to bring home.",
  robots: { index: false, follow: false },
};

export default function OdysseyPage() {
  return <OdysseyShell />;
}
