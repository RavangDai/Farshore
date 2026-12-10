"use client";
// The island map (M): the terrain painted from above by the runtime, the places
// you have found by name, the ones you have not as faint marks, and you.

import type { WorldSnapshot } from "../../engine/world/core/world-store";
import type { InputManager } from "../../systems/input/manager";
import { ActionKey } from "./world-hud";

export function IslandMap({ snap, input, onClose }: { snap: WorldSnapshot; input?: InputManager; onClose: () => void }) {
  const map = snap.mapImage;
  if (!map) return null;
  const toPct = (x: number, z: number) => ({ left: `${(x / map.span) * 50 + 50}%`, top: `${50 - (z / map.span) * 50}%` });
  const found = new Set(snap.discovered);
  const p = snap.player;
  return (
    <div className="ow-map-wrap">
      <section className="ow-map ow-glass" role="dialog" aria-labelledby="ow-map-title">
        <header>
          <h2 id="ow-map-title">{snap.regionName}</h2>
          <span>{found.size} of {snap.landmarks.length} places found</span>
        </header>
        <div className="ow-map-chart">
          <img src={map.url} alt="" draggable={false} />
          <span className="ow-map-north" aria-hidden="true">N</span>
          {snap.landmarks.map(l => {
            const known = found.has(l.id);
            return (
              <span key={l.id} className="ow-map-mark" data-known={known || undefined} style={toPct(l.at[0], l.at[1])}>
                <i aria-hidden="true" />
                <b>{known ? l.name : "?"}</b>
              </span>
            );
          })}
          <span className="ow-map-you" style={{ ...toPct(p.x, p.z), transform: `translate(-50%, -50%) rotate(${p.yaw}rad)` }} aria-label="You are here" role="img" />
        </div>
        <footer>
          <button type="button" className="ow-text-button" onClick={onClose}>
            <ActionKey input={input} action="map" small /> Close map
          </button>
        </footer>
      </section>
    </div>
  );
}
