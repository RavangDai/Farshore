"use client";
import { useRef } from "react";
import { columnHeight, rotatePiece, tierOf, TILE_NAMES, type Action, type PotionState, type Tile } from "../../../lib/encounters/mythic";
import { environmentUrl } from "../../../lib/assets/manifest";
import { imageFor, sprite, useTrialAssets } from "../../../lib/assets/preload";
import {
  Particles,
  Shake,
  clamp01,
  drawCover,
  filtered,
  glowDot,
  hash,
  lerp,
  useLogicalSize,
  useSceneLoop,
  type SceneFrame,
  type SceneQuality,
} from "../../../lib/render/scene-kit";
import { HERO } from "../../../lib/lore/names";

/**
 * Circe's Palace as an alchemy chamber: two glass potion cabinets, yours and
 * hers, either side of a bronze cauldron in candlelight. Every potion is a
 * vessel; matches burst into light, curses fly across the chamber as violet
 * orbs, and Circe's next brew is always shown.
 *
 * The engine (`PotionState`) owns both 6 x 10 boards, the falling pieces and
 * every match; this view only reads them.
 */

const COLS = 6, ROWS = 10;
const DELAY = [8000, 6200, 4600];
const RIVAL_DELAY = [6500, 5400, 4400];

/** How each potion looks: the flask tinted, a glow, and a mark. */
const POTIONS: Record<Exclude<Tile, 0>, { filter: string; glow: string; mark: string }> = {
  1: { filter: "hue-rotate(170deg) saturate(2.4) brightness(0.8)", glow: "#ff3a3a", mark: "" },
  2: { filter: "hue-rotate(-70deg) saturate(1.4) brightness(1.1)", glow: "#9cff7a", mark: "" },
  3: { filter: "hue-rotate(125deg) saturate(0.45) brightness(1.35)", glow: "#ffc6dc", mark: "swine" },
  4: { filter: "hue-rotate(80deg) saturate(1.6)", glow: "#b06bff", mark: "rune" },
  5: { filter: "grayscale(1) brightness(0.45) contrast(1.2)", glow: "#7a3aa8", mark: "curse" },
};

type Orb = { x0: number; y0: number; x1: number; y1: number; born: number };
type CirceFx = {
  particles: Particles;
  shake: Shake;
  board: Tile[];
  rivalBoard: Tile[];
  orbs: Orb[];
  bank: number;
  banner: { text: string; born: number; color: string } | null;
  chains: number;
};

function boards(w: number, h: number) {
  // On a narrow (phone) frame the cabinets take most of the width; the cauldron sits below them.
  const narrow = w < h * 1.1;
  const cell = Math.min((h * (narrow ? 0.56 : 0.64)) / ROWS, (w * (narrow ? 0.42 : 0.25)) / COLS);
  const bw = cell * COLS, bh = cell * ROWS;
  const top = narrow ? h * 0.12 : h * 0.2;
  const lx = narrow ? w * 0.27 : w * 0.22, rx = narrow ? w * 0.73 : w * 0.78;
  return { cell, bw, bh, top, left: { x: lx - bw / 2, y: top }, right: { x: rx - bw / 2, y: top } };
}

export function CirceScene({
  state,
  active,
  paused,
  still,
  effects,
  quality,
  shake,
  act,
  onReady,
}: {
  state: PotionState;
  active: boolean;
  paused: boolean;
  still: boolean;
  effects: number;
  quality: SceneQuality;
  shake: number;
  act: (a: Action) => void;
  onReady?: () => void;
}) {
  useTrialAssets("circe");
  const canvas = useRef<HTMLCanvasElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const box = useLogicalSize(host);
  const B = boards(box.w, box.h);
  const latest = useRef(state);
  latest.current = state;
  const shakeRef = useRef(shake);
  shakeRef.current = shake;
  const fx = useRef<CirceFx>({ particles: new Particles(480), shake: new Shake(), board: [...state.board], rivalBoard: [...state.rivalBoard], orbs: [], bank: state.bank, banner: null, chains: state.chains });
  useSceneLoop(canvas, { paused, still, effects, quality }, f => drawCirce(f, latest.current, fx.current, shakeRef.current), onReady);
  const s = state;
  return (
    <div ref={host} className="sc-scene sc-circe">
      <canvas ref={canvas} className="sc-canvas" aria-hidden="true" />
      <div className="sc-circe-side sc-circe-you">
        <span className="sc-label">{HERO.first}</span>
        <b>{s.score.toLocaleString()}</b>
      </div>
      <div className="sc-circe-side sc-circe-her">
        <span className="sc-label">Vessaline</span>
        <b>{s.rivalScore.toLocaleString()}</b>
      </div>
      <div className="sc-circe-bank" data-on={s.bank > 0 || undefined}>
        <span className="sc-label">Curses Vessaline holds</span>
        <b>{s.bank}</b>
      </div>
      <ul className="sc-circe-legend" aria-label="Potions">
        {([1, 2, 3, 4, 5] as const).map(t => (
          <li key={t} data-tile={t}>
            {TILE_NAMES[t]}
          </li>
        ))}
      </ul>
      <div className="sc-circe-pad" aria-label="Brewing controls">
        <button disabled={!active} onClick={() => act({ type: "column", direction: -1 })} aria-label="Move potions left">◀</button>
        <button disabled={!active} onClick={() => act({ type: "rotate" })}>Rotate</button>
        <button disabled={!active} onClick={() => act({ type: "drop" })} className="sc-circe-drop">Pour</button>
        <button disabled={!active} onClick={() => act({ type: "column", direction: 1 })} aria-label="Move potions right">▶</button>
      </div>
      <div
        className="sc-circe-columns"
        aria-hidden="true"
        style={{ left: `${(B.left.x / box.w) * 100}%`, top: `${(B.top / box.h) * 100}%`, width: `${(B.bw / box.w) * 100}%`, height: `${(B.bh / box.h) * 100}%` }}
        onPointerDown={e => {
          if (!active) return;
          const r = e.currentTarget.getBoundingClientRect();
          const x = Math.floor(((e.clientX - r.left) / r.width) * COLS);
          if (x >= 0 && x < COLS && x !== s.column) act({ type: "column", direction: x - s.column });
        }}
      />
    </div>
  );
}

function drawCirce(f: SceneFrame, s: PotionState, fx: CirceFx, shakeStrength: number) {
  const { c, w, h, t, dt } = f;
  const B = boards(w, h);
  const tier = tierOf(s.difficulty);

  // --- Events: cells that emptied burst; curses fly between the cabinets -----
  const diff = (before: Tile[], after: Tile[], origin: { x: number; y: number }) => {
    let cleared = 0, cursed = 0;
    for (let i = 0; i < before.length; i++) {
      if (before[i] && !after[i]) {
        cleared++;
        const x = origin.x + ((i % COLS) + 0.5) * B.cell, y = origin.y + (Math.floor(i / COLS) + 0.5) * B.cell;
        const glow = POTIONS[before[i] as Exclude<Tile, 0>].glow;
        fx.particles.burst(9, f.fx || 0.4, () => ({ kind: "spark", x, y, vx: (Math.random() - 0.5) * 260, vy: -60 - Math.random() * 200, life: 0.7, size: 6, color: glow, drag: 2, gravity: 160 }));
      }
    }
    for (let i = 0; i < after.length; i++) if (after[i] === 5 && before[i] !== 5) cursed++;
    return { cleared, cursed };
  };
  const mine = diff(fx.board, s.board, B.left);
  const hers = diff(fx.rivalBoard, s.rivalBoard, B.right);
  if (mine.cursed > 0) {
    for (let k = 0; k < Math.min(6, mine.cursed); k++) fx.orbs.push({ x0: B.right.x + B.bw / 2, y0: B.top + B.bh * 0.3, x1: B.left.x + B.bw * (0.2 + 0.12 * k), y1: B.top + B.bh * 0.15, born: t + k * 70 });
    fx.shake.add(0.35);
  }
  if (hers.cursed > 0) for (let k = 0; k < Math.min(6, hers.cursed); k++) fx.orbs.push({ x0: B.left.x + B.bw / 2, y0: B.top + B.bh * 0.3, x1: B.right.x + B.bw * (0.2 + 0.12 * k), y1: B.top + B.bh * 0.15, born: t + k * 70 });
  if (s.chains > fx.chains && s.chains > 1) fx.banner = { text: `${s.chains}-chain brew!`, born: t, color: "#ffe08a" };
  else if (mine.cleared >= 3 && !fx.banner) fx.banner = { text: "Brewed!", born: t, color: "#d6ffb0" };
  fx.board = [...s.board];
  fx.rivalBoard = [...s.rivalBoard];
  fx.chains = s.chains;
  fx.orbs = fx.orbs.filter(o => t - o.born < 900);
  if (fx.banner && t - fx.banner.born > 1400) fx.banner = null;
  fx.particles.update(dt);

  const shake = fx.shake.offset(t, dt || 0.016, shakeStrength * (f.still ? 0 : 1), 10);
  c.save();
  c.translate(shake.x, shake.y);

  // --- The chamber -------------------------------------------------------------
  const plate = imageFor(environmentUrl("circe"));
  if (plate) drawCover(c, plate, -20, -20, w + 40, h + 40, 0.55 + (f.still ? 0 : Math.sin(t / 9000) * 0.01), 0.5, 1.05);
  else {
    c.fillStyle = "#1a0c26";
    c.fillRect(0, 0, w, h);
  }
  c.fillStyle = "rgba(12,4,20,0.55)";
  c.fillRect(-20, -20, w + 40, h + 40);
  // Candles flickering along the shelves.
  const candles: [number, number][] = [[0.06, 0.62], [0.36, 0.84], [0.64, 0.84], [0.94, 0.62], [0.5, 0.22], [0.08, 0.28], [0.92, 0.28]];
  candles.forEach(([u, v], i) => {
    const flick = f.still ? 0.8 : 0.75 + 0.25 * Math.sin(t / (70 + i * 13) + i) * Math.sin(t / 230 + i);
    glowDot(c, w * u, h * v, 90 * flick, "#ffb050", 0.45 * flick);
    glowDot(c, w * u, h * v, 10, "#fff2c8", 0.9);
  });

  // --- The cauldron between the cabinets ------------------------------------------
  const pot = sprite("cauldron");
  const cx = w / 2, cy = h * 0.86;
  glowDot(c, cx, cy - h * 0.2, h * 0.35, "#9b4dff", 0.35 + 0.1 * Math.sin(t / 600));
  if (pot) {
    const ph = h * 0.36, pw = (pot.width / pot.height) * ph;
    c.drawImage(pot, cx - pw / 2, cy - ph, pw, ph);
  }
  // Rising violet smoke and bubbles.
  if (f.fx > 0) {
    for (let i = 0; i < 18; i++) {
      const u = ((t / 4000) + hash(i)) % 1;
      const x = cx + Math.sin(u * 7 + i) * 40 * u + (hash(i * 3) - 0.5) * 50;
      const y = cy - h * 0.3 - u * h * 0.45;
      const r = 30 + u * 110;
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(150,70,220,${0.22 * (1 - u) * f.fx})`);
      g.addColorStop(1, "rgba(150,70,220,0)");
      c.fillStyle = g;
      c.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // Floating ingredients orbiting the steam.
    const herbs = ["lotus", "potion"] as const;
    herbs.forEach((id, i) => {
      const img = sprite(id);
      if (!img) return;
      const a = t / 2400 + i * Math.PI;
      const x = cx + Math.cos(a) * w * 0.07, y = h * 0.5 + Math.sin(a) * h * 0.04;
      const sh = h * 0.07;
      c.globalAlpha = 0.85;
      c.drawImage(img, x - ((img.width / img.height) * sh) / 2, y - sh / 2, (img.width / img.height) * sh, sh);
      c.globalAlpha = 1;
    });
  }

  // --- The two cabinets ---------------------------------------------------------
  drawCabinet(f, s.board, B.left, B.cell, "#e2b562", t);
  drawCabinet(f, s.rivalBoard, B.right, B.cell, "#b07bff", t);
  // Your falling piece, its landing ghost, and the selected column.
  const colX = (o: { x: number }, col: number) => o.x + col * B.cell;
  c.fillStyle = "rgba(255,217,138,0.08)";
  c.fillRect(colX(B.left, s.column), B.top, B.cell, B.bh);
  drawPiece(f, s.board, s.piece, s.column, s.timer / DELAY[tier], B.left, B.cell, B.top);
  drawPiece(f, s.rivalBoard, rotatePiece(s.rivalPiece, s.rivalRotation), s.rivalColumn, s.rivalTimer / RIVAL_DELAY[tier], B.right, B.cell, B.top);
  // Next brews, beneath each cabinet.
  drawNext(f, s.next, B.left.x, B.top + B.bh + B.cell * 0.35, B.cell * 0.7, "Your next");
  drawNext(f, s.rivalNext, B.right.x, B.top + B.bh + B.cell * 0.35, B.cell * 0.7, "Vessaline's next");

  // Curses crossing the chamber.
  for (const o of fx.orbs) {
    const k = clamp01((t - o.born) / 700);
    if (k <= 0) continue;
    const x = lerp(o.x0, o.x1, k), y = lerp(o.y0, o.y1, k) - Math.sin(k * Math.PI) * h * 0.18;
    glowDot(c, x, y, 34, "#b04dff", 0.8 * (1 - k * 0.3));
    glowDot(c, x, y, 10, "#ffffff", 0.9);
  }
  fx.particles.draw(c);

  // A brewing banner over your cabinet.
  if (fx.banner) {
    const k = (t - fx.banner.born) / 1400;
    c.save();
    c.globalAlpha = k < 0.1 ? k / 0.1 : 1 - Math.max(0, k - 0.6) / 0.4;
    c.font = `700 ${Math.round(h * 0.05)}px "Cinzel Variable", "Cinzel", serif`;
    c.textAlign = "center";
    c.shadowColor = fx.banner.color;
    c.shadowBlur = 18;
    c.fillStyle = fx.banner.color;
    c.fillText(fx.banner.text, B.left.x + B.bw / 2, B.top + B.bh * 0.45 - k * 30);
    c.restore();
  }
  c.restore();
}

function vessel(c: CanvasRenderingContext2D, tile: Exclude<Tile, 0>, x: number, y: number, size: number, alpha = 1) {
  const flask = sprite("potion");
  const look = POTIONS[tile];
  c.save();
  c.globalAlpha = alpha;
  if (flask) {
    const img = filtered(flask, "potion", look.filter);
    const sh = size * 1.08, sw = (img.width / img.height) * sh;
    c.drawImage(img, x - sw / 2, y - sh / 2, sw, sh);
  } else {
    c.fillStyle = look.glow;
    c.beginPath();
    c.arc(x, y, size * 0.35, 0, Math.PI * 2);
    c.fill();
  }
  // A mark for the potions that are not simply brews.
  c.strokeStyle = look.mark === "curse" ? "#d79bff" : "#fff6e0";
  c.fillStyle = c.strokeStyle;
  c.lineWidth = Math.max(1.5, size * 0.05);
  if (look.mark === "swine") {
    // A boar's snout.
    c.beginPath();
    c.ellipse(x, y + size * 0.12, size * 0.13, size * 0.09, 0, 0, Math.PI * 2);
    c.stroke();
    c.beginPath();
    c.arc(x - size * 0.05, y + size * 0.12, size * 0.025, 0, Math.PI * 2);
    c.arc(x + size * 0.05, y + size * 0.12, size * 0.025, 0, Math.PI * 2);
    c.fill();
  } else if (look.mark === "rune") {
    c.beginPath();
    c.moveTo(x, y - size * 0.02);
    c.lineTo(x, y + size * 0.26);
    c.moveTo(x - size * 0.1, y + size * 0.04);
    c.lineTo(x, y + size * 0.13);
    c.lineTo(x + size * 0.1, y + size * 0.04);
    c.stroke();
  } else if (look.mark === "curse") {
    c.beginPath();
    c.moveTo(x - size * 0.12, y);
    c.lineTo(x + size * 0.12, y + size * 0.24);
    c.moveTo(x + size * 0.12, y);
    c.lineTo(x - size * 0.12, y + size * 0.24);
    c.stroke();
  }
  c.restore();
}

function drawCabinet(f: SceneFrame, board: Tile[], o: { x: number; y: number }, cell: number, trim: string, t: number) {
  const { c } = f;
  const bw = cell * COLS, bh = cell * ROWS;
  // Dark glass with a bronze frame.
  c.fillStyle = "rgba(8,4,16,0.72)";
  c.beginPath();
  c.roundRect(o.x - 10, o.y - 10, bw + 20, bh + 20, 12);
  c.fill();
  c.strokeStyle = trim;
  c.lineWidth = 3;
  c.stroke();
  c.strokeStyle = "rgba(255,255,255,0.06)";
  c.lineWidth = 1;
  for (let x = 1; x < COLS; x++) {
    c.beginPath();
    c.moveTo(o.x + x * cell, o.y);
    c.lineTo(o.x + x * cell, o.y + bh);
    c.stroke();
  }
  // Shelves.
  c.strokeStyle = "rgba(226,181,98,0.18)";
  for (let y = 1; y < ROWS; y++) {
    c.beginPath();
    c.moveTo(o.x, o.y + y * cell);
    c.lineTo(o.x + bw, o.y + y * cell);
    c.stroke();
  }
  // The ceiling line: a full top row ends the duel.
  c.strokeStyle = "rgba(255,90,90,0.45)";
  c.setLineDash([6, 6]);
  c.beginPath();
  c.moveTo(o.x, o.y + cell);
  c.lineTo(o.x + bw, o.y + cell);
  c.stroke();
  c.setLineDash([]);
  for (let i = 0; i < board.length; i++) {
    const tile = board[i];
    if (!tile) continue;
    const x = o.x + ((i % COLS) + 0.5) * cell, y = o.y + (Math.floor(i / COLS) + 0.5) * cell;
    // A tinted pane behind each vessel, so colours read at a glance.
    c.fillStyle = POTIONS[tile as Exclude<Tile, 0>].glow;
    c.globalAlpha = 0.2;
    c.beginPath();
    c.roundRect(x - cell * 0.44, y - cell * 0.44, cell * 0.88, cell * 0.88, cell * 0.16);
    c.fill();
    c.globalAlpha = 1;
    glowDot(c, x, y, cell * 0.55, POTIONS[tile as Exclude<Tile, 0>].glow, 0.18 + 0.06 * Math.sin(t / 500 + i));
    vessel(c, tile as Exclude<Tile, 0>, x, y, cell);
  }
}

function drawPiece(f: SceneFrame, board: Tile[], piece: Tile[], column: number, progress: number, o: { x: number; y: number }, cell: number, top: number) {
  const { c } = f;
  const landing = Math.max(0, ROWS - columnHeight(board, column) - piece.length);
  const fall = Math.min(landing, clamp01(progress) * landing);
  const x = o.x + (column + 0.5) * cell;
  piece.forEach((tile, i) => {
    if (!tile) return;
    // Ghost where it will land.
    c.globalAlpha = 0.25;
    c.strokeStyle = POTIONS[tile as Exclude<Tile, 0>].glow;
    c.lineWidth = 2;
    c.strokeRect(x - cell * 0.42, top + (landing + i) * cell + cell * 0.08, cell * 0.84, cell * 0.84);
    c.globalAlpha = 1;
    const y = top + (fall + i + 0.5) * cell;
    glowDot(c, x, y, cell * 0.7, POTIONS[tile as Exclude<Tile, 0>].glow, 0.35);
    vessel(c, tile as Exclude<Tile, 0>, x, y, cell);
  });
}

function drawNext(f: SceneFrame, next: Tile[], x: number, y: number, size: number, label: string) {
  const { c } = f;
  c.fillStyle = "rgba(233,215,174,0.85)";
  c.font = `600 ${Math.round(size * 0.32)}px "Inter Variable", sans-serif`;
  c.textAlign = "left";
  c.textBaseline = "middle";
  c.fillText(label.toUpperCase(), x, y + size * 0.5);
  next.forEach((tile, i) => {
    if (tile) vessel(c, tile as Exclude<Tile, 0>, x + size * (2.6 + i * 0.9), y + size * 0.5, size);
  });
}
