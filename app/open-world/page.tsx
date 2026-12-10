import type { Metadata } from "next";
import { OpenWorldShell } from "./open-world-shell";

export const metadata: Metadata = {
  title: "The Forgotten Shore | FARSHORE Open World",
  description: "Explore The Forgotten Shore: an island of olive groves, a ruined Temple of Athena, a watchtower and a hidden sea cave.",
  robots: { index: false, follow: false },
};

export default function OpenWorldPage() {
  return <OpenWorldShell />;
}
