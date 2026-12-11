"use client";
import dynamic from "next/dynamic";

// Babylon.js and Havok are browser-only and large: they load on this route alone, never on the server.
const OdysseyApp = dynamic(() => import("../../src/OdysseyApp"), {
  ssr: false,
  loading: () => <main className="ow-root"><div className="ow-loading" role="status"><p className="ow-loading-kicker">Farshore · The Odyssey</p><h1 className="ow-loading-title">The Journey Home</h1><p className="ow-loading-stage">Loading the engine…</p></div></main>,
});

export function OdysseyShell() {
  return <OdysseyApp />;
}
