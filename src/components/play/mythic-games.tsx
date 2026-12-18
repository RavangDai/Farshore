import { useFarshoreAtlas, useFarshoreSprites, drawFarshoreTile, drawFarshoreSprite } from "../../lib/render/farshore-rendering";
import { sceneFrame } from "../../lib/render/scene-details";
import { FIGURES, HERO } from "../../lib/lore/names";
import { useEffect, useRef, type CSSProperties } from "react";
import { columnHeight, rotatePiece, tierOf, TILE_NAMES, type Action, type GridState, type MythicState, type PotionState, type Tile } from "../../lib/encounters/mythic";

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

export function PotionTile({ tile }: { tile: Tile }) {
  if (!tile) return null;
  if (tile < 5) return <span className={`fs-item-icon fs-item-${tile + 11}`} aria-hidden="true"/>;
  return <svg viewBox="0 0 32 32" aria-hidden="true">{tile === 1 ? <><path fill="#d3a185" d="M10 2h12v6h-3v4l7 6v12H6V18l7-6V8h-3z"/><path fill="#bc5e8b" d="M8 20h16v8H8z"/></> : tile === 2 ? <><path fill="#9fd5aa" d="M15 29V8h3v21zM17 18C3 17 3 7 4 5c13 0 14 8 13 13M17 23c-1-13 6-17 12-17 0 10-5 16-12 17"/></> : tile === 3 ? <><path fill="#dba19c" d="M6 9 3 2l10 5h7l9-5-3 10v12l-5 5H10l-5-5V12z"/><path fill="#955d74" d="M10 18h13v8H10z"/><path fill="#263340" d="M8 12h3v3H8zM22 12h3v3h-3zM13 21h2v2h-2zM19 21h2v2h-2z"/></> : tile === 4 ? <><path fill="#baa7e8" d="m16 2 13 14-13 14L3 16z"/><path fill="none" stroke="#4b477e" strokeWidth="2" d="M16 7v18M9 12l7 5 7-5"/></> : <><path fill="#657582" d="M4 4h24v24H4z"/><path fill="#243846" d="m9 8 7 7 7-7 3 3-7 7 7 7-3 3-7-7-7 7-3-3 7-7-7-7z"/></>}</svg>;
}
function PotionBoard({ board, piece, column, rotation = 0, timer, delay, label }: { board: Tile[]; piece: Tile[]; column: number; rotation?: number; timer: number; delay: number; label: string }) {
  const h = columnHeight(board, column), items = rotatePiece(piece, rotation), ghostY = Math.max(0, 7 - h), fallY = Math.min(ghostY, timer / delay * ghostY);
  return <div className="m-potion-board" role="img" aria-label={`${label}. Column heights ${[0, 1, 2, 3, 4, 5].map(x => columnHeight(board, x)).join(", ")}. Selected column ${column + 1}.`}>
    {board.map((tile, i) => <span key={i} className={"m-potion-cell m-tile-" + tile}><PotionTile tile={tile}/></span>)}
    {items.map((tile, i) => <span key={`ghost${i}`} className="m-falling m-ghost-piece" style={{ left: `${column / 6 * 100}%`, top: `${(ghostY + i) * 10}%` }}><PotionTile tile={tile}/></span>)}
    {items.map((tile, i) => <span key={`piece${i}`} className="m-falling" style={{ left: `${column / 6 * 100}%`, top: `${(fallY + i) * 10}%` }}><PotionTile tile={tile}/></span>)}
  </div>;
}
export function PotionGame({ state: s, active, act }: { state: PotionState } & Controls) {
  const tier = tierOf(s.difficulty);
  return <div className="m-potion-game"><div className="m-potion-duel"><div><div className="m-board-heading"><span>{HERO.first.toUpperCase()}</span><span>{s.score} PTS</span></div><PotionBoard board={s.board} piece={s.piece} column={s.column} timer={s.timer} delay={[8000, 6200, 4600][tier]} label="Your board"/><div className="m-column-choices">{Array.from({ length: 6 }, (_, x) => <button key={x} aria-label={`Select column ${x + 1}`} aria-pressed={s.column === x} disabled={!active} onClick={() => act({ type: "column", direction: x - s.column })}>{x + 1}</button>)}</div><div className="m-potion-next"><span>YOUR NEXT</span>{s.next.map((tile, i) => <span key={i}><PotionTile tile={tile}/></span>)}</div></div><div className="m-versus">VS<span>{s.bank}<small>banked curses</small></span></div><div><div className="m-board-heading"><span>{FIGURES.alchemist.toUpperCase()}</span><span>{s.rivalScore} PTS</span></div><PotionBoard board={s.rivalBoard} piece={s.rivalPiece} column={s.rivalColumn} rotation={s.rivalRotation} timer={s.rivalTimer} delay={[6500, 5400, 4400][tier]} label="Vessaline's board"/><div className="m-potion-next"><span>{FIGURES.alchemist.toUpperCase()} NEXT</span>{s.rivalNext.map((tile, i) => <span key={i}><PotionTile tile={tile}/></span>)}</div></div></div><div className="m-legend m-potion-legend">{([1, 2, 3, 4, 5] as Tile[]).map(tile => <span key={tile}><PotionTile tile={tile}/>{TILE_NAMES[tile]}</span>)}</div><div className="m-controls m-button-row"><button className="a-btn" disabled={!active} aria-label="Move potions left" onClick={() => act({ type: "column", direction: -1 })}>←</button><button className="a-btn" disabled={!active} onClick={() => act({ type: "rotate" })}>Rotate ↑</button><button className="a-btn a-primary" disabled={!active} onClick={() => act({ type: "drop" })}>Drop <kbd>SPACE</kbd></button><button className="a-btn" disabled={!active} aria-label="Move potions right" onClick={() => act({ type: "column", direction: 1 })}>→</button></div><p className="m-help">Three in a row or column · Wakeroot frees glass husks · Clear chains to send curses</p></div>;
}

function useCanvas(draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => { const ctx = canvas.current?.getContext("2d"); if (ctx) draw(ctx); }, [draw]);
  return canvas;
}
function sea(ctx: CanvasRenderingContext2D, t: number) {
  const g = ctx.createLinearGradient(0, 0, 0, 400); g.addColorStop(0, "#1e4b58"); g.addColorStop(1, "#0b2d3e"); ctx.fillStyle = g; ctx.fillRect(0, 0, 800, 400);
  ctx.strokeStyle = "#86c6bf30"; ctx.lineWidth = 2;
  for (let y = 30; y < 400; y += 28) for (let x = 0; x < 800; x += 90) { ctx.beginPath(); ctx.moveTo(x + Math.sin(t + y) * 7, y); ctx.lineTo(x + 35 + Math.sin(t + y) * 7, y); ctx.stroke(); }
}

export function MythicGame({ state, active, act, still }: { state: MythicState; still: boolean } & Controls) {
  if (state.id === "cyclops") return <GridGame state={state} active={active} act={act}/>;
  if (state.id === "circe") return <PotionGame state={state} active={active} act={act}/>;
  // The Sirens' rhythm passage is drawn by scenes/sirens-scene.tsx.
  // Scylla & Charybdis is drawn by scenes/strait-scene.tsx.
  // The bow is drawn in the 3D hall (hall-game.tsx), never here.
  return null;
}
