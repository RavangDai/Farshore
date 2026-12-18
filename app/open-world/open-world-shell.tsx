"use client";
import dynamic from "next/dynamic";
import { GAME } from "../../src/lib/lore/names";

// Babylon.js and Havok are browser-only and large: they load on this route alone, never on the server.
const OpenWorldApp = dynamic(() => import("../../src/OpenWorldApp"), {
  ssr: false,
  loading: () => <main className="ow-root"><div className="ow-loading" role="status"><p className="ow-loading-kicker">{GAME.name} · Open World</p><h1 className="ow-loading-title">The Forgotten Shore</h1><p className="ow-loading-stage">Loading the engine…</p></div></main>,
});

export function OpenWorldShell() {
  return <OpenWorldApp />;
}
