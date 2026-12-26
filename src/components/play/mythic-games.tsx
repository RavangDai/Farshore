import { FIGURES, HERO } from "../../lib/lore/names";
import type { CSSProperties } from "react";
import { tierOf, type Action, type GridState, type MythicState } from "../../lib/encounters/mythic";

type Controls = { active: boolean; act: (action: Action) => void };
function Sheep() { return <svg viewBox="0 0 40 32" aria-hidden="true"><path fill="#d9d7bd" d="M5 8h25v18H5zM10 3h16v7H10z"/><path fill="#66727a" d="M26 9h11v14H26zM8 24h5v8H8zM22 24h5v8h-5z"/><path fill="#142732" d="M33 12h3v3h-3z"/></svg>; }
export function GridGame({ state: s, active, act }: { state: GridState } & Controls) {
  const limit = s.practice ? 4 : [32, 26, 22][tierOf(s.difficulty)];
  const canMove = active && (s.phase === "player" || !s.evaded);
  return <div className="m-grid-game"><div className="m-board-heading"><span>{s.phase === "warning" ? `${FIGURES.giant.toUpperCase()} SMASHES NEXT` : `${HERO.first.toUpperCase()} MOVES NEXT`}</span><span>Turn {s.turn} / {limit}</span></div><div className="m-cave" role="group" aria-label="Eight by eight cavern. Tap a neighboring tile to move.">{Array.from({ length: 64 }, (_, i) => {
    const x = i % 8, y = Math.floor(i / 8), player = s.player.x === x && s.player.y === y, sheep = s.sheep.some(p => p.x === x && p.y === y), wall = s.walls.some(p => p.x === x && p.y === y), exit = x === 7 && (y === 0 || y === 7), threatened = s.phase === "warning" && x >= s.target.x && x <= s.target.x + 1 && y >= s.target.y && y <= s.target.y + 1;
    const adjacent = Math.abs(x - s.player.x) + Math.abs(y - s.player.y) === 1;
    const noise = s.noise.some(p => p.x === x && p.y === y);
    return <button key={i} className={"m-cave-tile" + (player ? " m-player" : "") + (wall ? " m-rock" : "") + (exit ? " m-exit" : "") + (threatened ? " m-threat" : "") + (noise ? " m-noise" : "")} style={{ "--heat": Math.min(.55, s.heat[i] / 8) } as CSSProperties} disabled={!active || !adjacent || wall || s.phase === "warning" && s.evaded} onClick={() => act({ type: "move", dx: x - s.player.x, dy: y - s.player.y })} aria-label={`Row ${y + 1}, column ${x + 1}${player ? `, ${HERO.first}` : wall ? ", rock" : sheep ? ", mossgoats shelter" : exit ? ", exit" : ", open stone"}${threatened ? ", marked for smash" : ""}`}>
      {sheep && <Sheep/>}{exit && <span aria-hidden="true">⇥</span>}{wall && <span aria-hidden="true">◆</span>}{player && <span className="m-odysseus" aria-hidden="true">{s.hidden ? "N" : "O"}</span>}{threatened && <span className="m-smash-corner" aria-hidden="true">!</span>}
    </button>;
  })}</div><div className="m-legend"><span><i className="m-key-player"/>{HERO.first}</span><span><i className="m-key-exit"/>Exit</span><span><i className="m-key-noise"/>Noise</span><span><i className="m-key-danger"/>Smash</span></div><div className="m-controls"><div className="a-segment"><button aria-pressed={s.stance === "sneak"} disabled={!active || s.phase !== "player"} onClick={() => act({ type: "stance", stance: "sneak" })}>Sneak · 1 tile</button><button aria-pressed={s.stance === "dash"} disabled={!active || s.phase !== "player"} onClick={() => act({ type: "stance", stance: "dash" })}>Dash · 2 tiles</button></div><div className="m-direction-pad"><button className="a-btn" disabled={!canMove} onClick={() => act({ type: "move", dx: 0, dy: -1 })} aria-label="Move up">↑</button><button className="a-btn" disabled={!canMove} onClick={() => act({ type: "move", dx: -1, dy: 0 })} aria-label="Move left">←</button><button className="a-btn" disabled={!active || s.phase !== "player" || !s.sheep.some(p => p.x === s.player.x && p.y === s.player.y)} onClick={() => act({ type: "hide" })}>Hide</button><button className="a-btn" disabled={!canMove} onClick={() => act({ type: "move", dx: 1, dy: 0 })} aria-label="Move right">→</button><button className="a-btn" disabled={!canMove} onClick={() => act({ type: "move", dx: 0, dy: 1 })} aria-label="Move down">↓</button></div></div><p className="m-help">Arrows / WASD · Sheep mask quiet moves · One evade step during each warning</p></div>;
}

export function MythicGame({ state, active, act, still }: { state: MythicState; still: boolean } & Controls) {
  if (state.id === "cyclops") return <GridGame state={state} active={active} act={act}/>;
  // The glasshouse is drawn by scenes/glasshouse-scene.tsx.
  // The Sirens' rhythm passage is drawn by scenes/sirens-scene.tsx.
  // Scylla & Charybdis is drawn by scenes/strait-scene.tsx.
  // The bow is drawn in the 3D hall (hall-game.tsx), never here.
  return null;
}
