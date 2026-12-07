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
import "../src/styles/glass-key.css";
import { deploymentMode } from "../server/lib/deployment";
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "FARSHORE | Eight Trials. One Journey Home.",
  description: "FARSHORE: a cinematic voyage through eight trials from Homer’s Odyssey, against trained and adaptive AI rivals. Rescue your crew, outwit the gods, and bring Odysseus home.",
  robots: { index: false, follow: false },
  // Declared explicitly: without this the browser falls back to requesting
  // /favicon.ico, which this project does not ship, and logs a 404.
  icons: { icon: [{ url: "/favicon.svg", type: "image/svg+xml" }] },
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  // Which edition this server is (server/lib/deployment.ts): "online" has no AI features.
  return <html lang="en" data-deployment={deploymentMode()}><body>{children}</body></html>;
}
