import type { Metadata } from "next";
import "@fontsource-variable/cinzel/wght.css";
import "@fontsource-variable/cormorant-garamond/wght.css";
import "@fontsource-variable/cormorant-garamond/wght-italic.css";
import "@fontsource-variable/inter/wght.css";
import "../src/styles/global.css";
import "./online.css";
import "../src/styles/farshore-brand.css";
import "../src/styles/cinema-shell.css";
import "../src/styles/glass.css";
import "../src/styles/glass-settings.css";
import "../src/styles/glass-auth.css";
import { deploymentMode } from "../server/lib/deployment";
import { GAME, WORLD } from "../src/lib/lore/names";
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: GAME.full,
  description: `${GAME.full}. Eight islands, eight trials, eight stones that hold ${WORLD.veil}. Rescue your crew, outwit adaptive rivals, and find the way beyond.`,
  robots: { index: false, follow: false },
  // Declared explicitly: without this the browser falls back to requesting
  // /favicon.ico, which this project does not ship, and logs a 404.
  icons: { icon: [{ url: "/favicon.svg", type: "image/svg+xml" }] },
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  // Which edition this server is (server/lib/deployment.ts): "online" has no AI features.
  return <html lang="en" data-deployment={deploymentMode()}><body>{children}</body></html>;
}
