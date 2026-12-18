"use client";
import dynamic from "next/dynamic";
import { GAME } from "../../src/lib/lore/names";

// Babylon.js and Havok are browser-only and large: they load on this route alone, never on the server.
const OdysseyApp = dynamic(() => import("../../src/OdysseyApp"), {
  ssr: false,
  loading: () => <main className="ow-root"><div className="ow-loading" role="status"><p className="ow-loading-kicker">{GAME.name} · {GAME.subtitle}</p><h1 className="ow-loading-title">The Journey</h1><p className="ow-loading-stage">Loading the engine…</p></div></main>,
});

export function JourneyShell() {
  return <OdysseyApp />;
}
