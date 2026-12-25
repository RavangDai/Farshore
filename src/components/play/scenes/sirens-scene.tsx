"use client";
import type { RefObject } from "react";
import type { Action as InputAction } from "../../../systems/input/profiles";
import type { InputManager } from "../../../systems/input/manager";
import { pointerBinding, useControlLabels } from "../../../systems/input/use-input";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Action, SongState } from "../../../lib/encounters/mythic";
import { passageProgress, sectionStart } from "../../../lib/encounters/sirens-rhythm";
import { SPRITE_POINTS, SPRITES, environmentUrl } from "../../../lib/assets/manifest";
import { imageFor, sprite, useTrialAssets } from "../../../lib/assets/preload";
import {
  Particles,
  Shake,
  aura,
  clamp01,
  drawCover,
  drawSprite,
  glowDot,
  hash,
  lerp,
  useLogicalSize,
  useSceneLoop,
  withAlpha,
  type SceneFrame,
  type SceneQuality,
} from "../../../lib/render/scene-kit";
import type { VoyageTier } from "../../../lib/story/voyage-quality";
import type { ChoirStage } from "../../../engine/trials/choir-stage";
import { STAGE_TIER, usePainted, useSeaStage } from "./use-sea-stage";

/**
 * Sirens' Passage: a four-lane rhythm passage on the golden lyre.
 *
 * Gems fall down the lyre's four strings to the golden line; A, S, D and F
 * (or a tap on the lane) strike them. The engine (`sirens-rhythm.ts`) owns the
 * chart, the song clock and every judgement. This view draws the chart at the
 * song time it extrapolates from the engine's clock, and stamps each press
 * with that same song time (less the player's calibrated offset), so a press
 * is judged at the instant it was made, not at the next simulation step.
 */

export const LANES = [
  { name: "Red", key: "A", color: "#ff5b4f", deep: "#7a1410", freq: 0.018 },
  { name: "Blue", key: "S", color: "#4fb0ff", deep: "#0d3a78", freq: 0.023 },
  { name: "Green", key: "D", color: "#3fe08e", deep: "#0b5a33", freq: 0.028 },
  { name: "Gold", key: "F", color: "#ffcf52", deep: "#7a5208", freq: 0.034 },
] as const;
const STRINGS: Partial<Record<InputAction, number>> = { note1: 0, note2: 1, note3: 2, note4: 3 };
const NOTE_ACTIONS = ["note1", "note2", "note3", "note4"] as const;
export const OFFSET_KEY = "farshore-rhythm-offset-ms";
const OFFSET_LIMIT = 150;
const readOffset = () => {
  try {
    const v = Number(localStorage.getItem(OFFSET_KEY));
    return Number.isFinite(v) ? Math.max(-OFFSET_LIMIT, Math.min(OFFSET_LIMIT, v)) : 0;
  } catch {
    return 0;
  }
};
const saveOffset = (v: number) => {
  try {
    localStorage.setItem(OFFSET_KEY, String(v));
  } catch {
    /* storage is optional */
  }
};

/**
 * The Wayharp's four strings are the four lanes: each lane runs down its
 * painted string, from the yoke to its pin on the soundbox (SPRITE_POINTS.lyre:
 * the strings are painted out of the sprite and drawn here, lit per lane). The
 * hit line crosses them just above the pins; the keys sit on the soundbox.
 */
const HARP = SPRITE_POINTS.lyre;
const PEGS = HARP.strings;
const LYRE_ASPECT = SPRITES.lyre.w / SPRITES.lyre.h;
const TOP_V = HARP.top;
const HIT_V = 0.72;
const KEY_V = 0.875;
/** The strings are parallel: the lanes do not splay. */
const SPLAY = 1;
/** Where a drawn string ends: its pin on the soundbox, in lane units (0 at the yoke, 1 on the hit line). */
const STRING_END = (HARP.bottom - TOP_V) / (HIT_V - TOP_V);
/** The Choir wraith's lips and throat glow (she is painted facing left, toward the harp). */
const LIPS = SPRITE_POINTS.siren.lips;
const THROAT = SPRITE_POINTS.siren.throat;

/** Where the lyre, its lanes, the hit line and the keys sit in a w x h scene. */
export function lyreLayout(w: number, h: number) {
  const lyreH = Math.min(h * 0.9, (w * 0.62) / LYRE_ASPECT);
  const lyreW = lyreH * LYRE_ASPECT;
  const cx = w / 2;
  const top = h * 0.085;
  const left = cx - lyreW / 2;
  const at = (fx: number, fy: number) => ({ x: left + fx * lyreW, y: top + fy * lyreH });
  const strings = PEGS.map(p => ({ top: at(p, TOP_V), hit: at(0.5 + (p - 0.5) * SPLAY, HIT_V) }));
  const hitY = top + HIT_V * lyreH;
  const keyY = top + KEY_V * lyreH;
  const spacing = strings[1].hit.x - strings[0].hit.x;
  return { lyreH, lyreW, cx, top, left, strings, hitY, keyY, spacing, gem: lyreH * 0.036 };
}
type Layout = ReturnType<typeof lyreLayout>;

/** A lane's point at `u`: 0 at its peg, 1 on the hit line, past 1 below it. */
function along(L: Layout, lane: number, u: number) {
  const s = L.strings[lane];
  return { x: lerp(s.top.x, s.hit.x, u), y: lerp(s.top.y, s.hit.y, u) };
}

type Pop = { text: string; lane: number; born: number; color: string; big: boolean };
type SirenFx = {
  keys: string[];
  particles: Particles;
  shake: Shake;
  strings: { amp: number; glow: number; miss: number; press: number }[];
  pops: Pop[];
  lastJudge: number;
  wisps: { from: { x: number; y: number }; born: number }[];
  sync: { clock: number; perf: number };
  beatFlash: number;
  lastBeat: number;
  sing: number;
  mouth: { x: number; y: number };
  /** Real time (ms) of the last frame: judgement words, string glows and wisps fade on it, even in reduced motion. */
  real: number;
};

type Props = {
  state: SongState;
  active: boolean;
  paused: boolean;
  still: boolean;
  effects: number;
  quality: SceneQuality;
  shake: number;
  act: (action: Action) => void;
  onReady?: () => void;
  temporaryTiming?: boolean;
  inputCommands: RefObject<((action: InputAction) => void) | null>;
  input: InputManager;
};

/**
 * The harp over the Choir Narrows at sea (engine/trials/choir-stage.ts). The painted passage stands in on the Lite
 * setting, without WebGL 2, or if the stage cannot load.
 */
export function SirensScene(props: Props) {
  const [painted, fail] = usePainted("sirens", props.quality);
  if (painted || props.quality === "lite") return <Harp {...props} />;
  return <HarpAtSea {...props} tier={STAGE_TIER[props.quality]} onFail={fail} />;
}

function HarpAtSea({ tier, onFail, ...props }: Props & { tier: VoyageTier; onFail: () => void }) {
  const { state, paused, still, effects, shake, onReady } = props;
  const { host, shown } = useSeaStage<SongState, ChoirStage>(`sirens|${tier}`, async () => {
    const { ChoirStage } = await import("../../../engine/trials/choir-stage");
    return at => new ChoirStage(at, { tier });
  }, { state, paused, still, effects, shake, onReady, onFail });
  return <Harp {...props} onReady={undefined} shown={shown} sea={<div ref={host} className="sc-stage" aria-hidden="true" />} />;
}

/** The harp, its notes and the singer beside it. `sea`: what they stand in front of; without it, the painted passage. */
function Harp({
  state,
  active,
  paused,
  still,
  effects,
  quality,
  act,
  onReady,
  temporaryTiming = false,
  inputCommands,
  input,
  sea,
  shown,
}: Props & { sea?: ReactNode; shown?: boolean }) {
  useTrialAssets("sirens");
  const label = useControlLabels("sirens");
  const keys = NOTE_ACTIONS.map(label);
  const canvas = useRef<HTMLCanvasElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const box = useLogicalSize(host);
  const latest = useRef(state);
  latest.current = state;
  const live = useRef({ active, paused });
  live.current = { active, paused };
  const offset = useRef(0);
  const [toast, setToast] = useState<{ text: string; key: number } | null>(null);
  const fx = useRef<SirenFx>({
    keys,
    particles: new Particles(520),
    shake: new Shake(),
    strings: LANES.map(() => ({ amp: 0, glow: 0, miss: 0, press: 0 })),
    pops: [],
    lastJudge: 0,
    wisps: [],
    sync: { clock: -1, perf: 0 },
    beatFlash: 0,
    lastBeat: -1,
    sing: 0,
    mouth: { x: 0, y: 0 },
    real: 0,
  });
  fx.current.keys = keys;
  useEffect(() => {
    offset.current = readOffset();
  }, []);

  /**
   * The song time now: the engine's clock plus the real time since it last
   * stepped (at most one frame or so), so gems glide between steps and a press
   * between steps is stamped with when it happened.
   */
  const songNow = () => {
    const s = latest.current, f = fx.current;
    const now = performance.now();
    if (s.clock !== f.sync.clock) f.sync = { clock: s.clock, perf: now };
    if (!live.current.active || live.current.paused) return s.clock;
    return s.clock + Math.min(60, now - f.sync.perf);
  };

  const strike = (lane: number) => {
    if (!live.current.active || live.current.paused) return;
    fx.current.strings[lane].press = 1;
    act({ type: "note", lane, at: songNow() - offset.current });
  };

  const nudge = (by: number, why?: string) => {
    offset.current = Math.max(-OFFSET_LIMIT, Math.min(OFFSET_LIMIT, Math.round(offset.current + by)));
    if (!temporaryTiming) saveOffset(offset.current);
    const value = `${offset.current > 0 ? "+" : ""}${offset.current} ms`;
    setToast({ text: why ? `${why} Timing offset ${value}. ${label("timingEarlier")} and ${label("timingLater")} fine-tune.` : `Timing offset ${value}`, key: Date.now() });
  };

  useEffect(() => {
    inputCommands.current = action => {
      const lane = STRINGS[action];
      if (lane !== undefined) strike(lane);
      else if (action === "timingEarlier" || action === "timingLater") nudge(action === "timingEarlier" ? -10 : 10);
    };
    return () => { inputCommands.current = null; };
  });

  // When the practice notes are done: if the strikes were consistently early or late, shift the offset toward them.
  // Not again if this scene is swapped for the other one while the song plays.
  const calibrated = useRef(state.phase !== "tutorial");
  useEffect(() => {
    if (calibrated.current || state.phase === "tutorial") return;
    calibrated.current = true;
    if (state.offsets.length < 3) return;
    const sorted = [...state.offsets].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    if (Math.abs(median) < 35) return;
    nudge(median * 0.8, `Your practice strikes landed ${Math.abs(Math.round(median))} ms ${median > 0 ? "late" : "early"}.`);
  }, [state.phase, state.offsets]);
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3600);
    return () => clearTimeout(id);
  }, [toast]);

  // Development only: the browser checks read the chart and the song clock to play the passage through the real keys.
  useEffect(() => {
    if (process.env.NODE_ENV === "production") return;
    const w = window as unknown as { __sirens?: unknown };
    w.__sirens = { state: () => latest.current, now: () => songNow(), offset: () => offset.current };
    return () => {
      delete w.__sirens;
    };
  }, []);

  useSceneLoop(canvas, { paused, still, effects, quality }, frame => drawSirens(frame, latest.current, fx.current, songNow(), !!sea), onReady, !!sea);

  const s = state;
  const L = lyreLayout(box.w, box.h);
  const sinceSection = s.phase === "song" ? s.clock - sectionStart(s, s.section) : Infinity;
  const banner = sinceSection < 1600 ? (s.section === 1 ? "The song begins" : `Verse ${s.section} of ${s.sections}`) : null;
  const tutorialLeft = s.phase === "tutorial" ? s.chart.filter(n => n.section === 0 && !n.result).length : 0;
  return (
    <div ref={host} className={`sc-scene sc-sirens2${sea ? " sc-sea" : ""}`} data-shown={shown || undefined} data-phase={s.phase}>
      {sea}
      <canvas ref={canvas} className="sc-canvas" aria-hidden="true" />
      {s.phase === "tutorial" && !temporaryTiming && (
        <div className="sr2-tutorial" role="status">
          <b>Press the matching key when a note reaches the golden line.</b>
          <span>
            {tutorialLeft ? `${tutorialLeft} practice ${tutorialLeft === 1 ? "note" : "notes"}` : "Ready"} · {keys.join(" ")} or tap the lanes
          </span>
        </div>
      )}
      {banner && (
        <div className="sr2-banner" key={s.section} aria-hidden="true">
          {banner}
        </div>
      )}
      {toast && (
        <div className="sr2-toast" key={toast.key} role="status">
          {toast.text}
        </div>
      )}
      <div className="sr2-lanes" role="group" aria-label="Wayharp strings">
        {LANES.map((lane, i) => {
          const x = L.strings[i].hit.x - L.spacing / 2;
          const y = L.hitY - L.lyreH * 0.3;
          return (
            <button
              key={lane.name}
              type="button"
              className="sr2-lane"
              tabIndex={-1}
              disabled={!active}
              style={{
                left: `${(x / box.w) * 100}%`,
                top: `${(y / box.h) * 100}%`,
                width: `${(L.spacing / box.w) * 100}%`,
                height: `${((L.keyY + L.gem * 1.4 - y) / box.h) * 100}%`,
              }}
              aria-label={`${lane.name} string, key ${fx.current.keys[i]}`}
              {...pointerBinding(input, NOTE_ACTIONS[i])}
            />
          );
        })}
      </div>
      <p className="sr-only" aria-live="polite">
        {s.judge && s.judge.grade !== "stray" ? `${s.judge.grade} on ${LANES[s.judge.lane].name}` : ""}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

function drawSirens(f: SceneFrame, s: SongState, fx: SirenFx, now: number, atSea: boolean) {
  const { c, w, h, t, dt } = f;
  if (atSea) c.clearRect(0, 0, w, h);
  const L = lyreLayout(w, h);
  const temptation = clamp01(s.temptation / 100);
  // Feedback runs on real time: in reduced motion the scene clock stands still, but a
  // word or a glow must still fade. Only movement (particles, shake, vibration) stops.
  const real = performance.now();
  const step = fx.real ? Math.min(0.1, (real - fx.real) / 1000) : 0;
  fx.real = real;
  const burst = f.still ? 0 : f.fx;

  // Judgements from the engine become string, word and particle effects.
  if (s.judge && s.judge.seq !== fx.lastJudge) {
    fx.lastJudge = s.judge.seq;
    const j = s.judge, lane = LANES[j.lane];
    const at = along(L, j.lane, 1);
    const st = fx.strings[j.lane];
    if (j.grade === "perfect" || j.grade === "good") {
      st.amp = j.grade === "perfect" ? 1.25 : 0.85;
      st.glow = 1;
      fx.pops.push({ text: j.grade === "perfect" ? "Perfect" : "Good", lane: j.lane, born: real, color: j.grade === "perfect" ? "#ffe39a" : "#d6ecff", big: j.grade === "perfect" });
      const n = j.grade === "perfect" ? 28 : 8;
      fx.particles.burst(n, burst, k => {
        const a = (k / n) * Math.PI * 2 + Math.random() * 0.3;
        const v = j.grade === "perfect" ? 160 + Math.random() * 260 : 90 + Math.random() * 120;
        return { kind: "spark", x: at.x, y: at.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.7 - 50, life: 0.45 + Math.random() * 0.4, size: 4 + Math.random() * 6, color: k % 3 ? lane.color : "#fff3c0", drag: 2.4 };
      });
      if (j.grade === "perfect") fx.particles.burst(3, burst, k => ({ kind: "glyph", glyph: k % 2 ? "♪" : "♫", x: at.x + (k - 1) * 18, y: at.y - 24, vx: (k - 1) * 40, vy: -150, life: 1, size: 13, color: lane.color, drag: 0.8 }));
    } else if (j.grade === "miss") {
      st.miss = 1;
      fx.pops.push({ text: "Miss", lane: j.lane, born: real, color: "#d59bff", big: false });
      if (j.noteId && s.phase !== "tutorial") {
        fx.wisps.push({ from: at, born: real });
        if (!f.still) fx.shake.add(0.2);
      }
    } else {
      st.miss = Math.max(st.miss, 0.45);
    }
  }
  // The hit line pulses on the beat, harder on the bar.
  const beatIndex = now >= s.songStart ? Math.floor((now - s.songStart) / s.beat) : -1;
  if (beatIndex !== fx.lastBeat) {
    fx.lastBeat = beatIndex;
    if (beatIndex >= 0 && !s.done) fx.beatFlash = beatIndex % 4 === 0 ? 1 : 0.5;
  }
  fx.beatFlash = Math.max(0, fx.beatFlash - step * 3.2);
  for (const st of fx.strings) {
    st.amp *= Math.exp(-step * 2.6);
    st.glow = Math.max(0, st.glow - step * 1.7);
    st.miss = Math.max(0, st.miss - step * 1.8);
    st.press = Math.max(0, st.press - step * 6);
  }
  // The Siren sings harder while notes are close to the line.
  const singing = s.phase === "song" && s.chart.some(n => n.section > 0 && !n.result && n.at - now < 700 && n.at - now > -100);
  fx.sing = lerp(fx.sing, singing ? 1 : 0.25, Math.min(1, step * 4));
  fx.pops = fx.pops.filter(p => real - p.born < 620);
  fx.wisps = fx.wisps.filter(p => real - p.born < 900);
  if (f.still) fx.particles.clear();
  else fx.particles.update(dt);
  const shake = fx.shake.offset(t, step || 0.016, f.still ? 0 : 1, 8);

  c.save();
  c.translate(shake.x, shake.y);
  if (!atSea) drawPassage(f, s, L, temptation);
  drawSinger(f, fx, L, temptation);
  drawLyre(f, s, fx, L, now, atSea ? 0.8 : 0.7);
  fx.particles.draw(c);
  c.restore();
  // Temptation closes in at the edges, violet.
  if (temptation > 0.05) {
    const g = c.createRadialGradient(w / 2, h * 0.55, h * 0.4, w / 2, h * 0.55, h * 1.05);
    g.addColorStop(0, "rgba(150,40,200,0)");
    g.addColorStop(1, `rgba(150,40,200,${Math.min(0.5, temptation * 0.5)})`);
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  }
}

/** The painted strait by moonlight, and the ship working through it. */
function drawPassage(f: SceneFrame, s: SongState, L: Layout, temptation: number) {
  const { c, w, h, t } = f;
  const plate = imageFor(environmentUrl("sirens"));
  if (plate) drawCover(c, plate, -20, -20, w + 40, h + 40, 0.5 + (f.still ? 0 : Math.sin(t / 9000) * 0.01), 0.46, 1.04);
  else {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#0b1838");
    g.addColorStop(1, "#050a18");
    c.fillStyle = g;
    c.fillRect(-20, -20, w + 40, h + 40);
  }
  c.fillStyle = "rgba(4,8,22,0.3)";
  c.fillRect(-20, -20, w + 40, h + 40);
  // Moonlight glinting on the swell.
  if (f.fx > 0) {
    c.globalCompositeOperation = "lighter";
    c.fillStyle = "#cfe2ff";
    for (let i = 0; i < 28; i++) {
      const k = i / 28, y = lerp(h * 0.6, h * 0.97, k * k);
      const x = w * 0.22 + (hash(i * 7.7) - 0.5) * lerp(70, 300, k) + (f.still ? 0 : Math.sin(t / 2200 + i) * 6);
      c.globalAlpha = (0.05 + 0.1 * (f.still ? 0.6 : 0.5 + 0.5 * Math.sin(t / (300 + hash(i) * 500) + i))) * f.fx;
      c.beginPath();
      c.ellipse(x, y, lerp(10, 80, k), lerp(0.8, 2.4, k), 0, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
    c.globalCompositeOperation = "source-over";
  }

  // The ship, rowing from the left edge toward the far side of the passage as the song goes on.
  const ship = sprite("ship");
  const progress = passageProgress(s);
  if (ship) {
    const reach = Math.max(w * 0.16, L.left - h * 0.06);
    const sx = lerp(w * 0.06, reach, progress);
    const bob = f.still ? 0 : Math.sin(t / 1300) * 3;
    const sy = h * lerp(0.74, 0.66, progress) + bob;
    const sh = h * lerp(0.15, 0.12, progress), sw = (ship.width / ship.height) * sh;
    // Wake behind the hull.
    c.globalAlpha = 0.22;
    c.fillStyle = "#d8e6ff";
    c.beginPath();
    c.ellipse(sx - sw * 0.5, sy - 3, sw * 0.65, 4, 0, 0, Math.PI * 2);
    c.fill();
    c.globalAlpha = 1;
    // The Farshore is painted sailing right, the way she rows here.
    drawSprite(c, ship, sx, sy, sh, { rot: f.still ? 0 : Math.sin(t / 1700) * 0.025 + temptation * 0.05 });
    const lamp = SPRITE_POINTS.ship.lantern;
    glowDot(c, sx + (lamp.x - 0.5) * sw, sy - (1 - lamp.y) * sh, 14, "#ffb763", 0.55);
  }
}

/** One Choir wraith to the right, singing toward the harp (painted facing it). */
function drawSinger(f: SceneFrame, fx: SirenFx, L: Layout, temptation: number) {
  const { c, w, h, t } = f;
  const siren = sprite("siren");
  const right = L.left + L.lyreW;
  const size = Math.min(h * 0.72, Math.max(h * 0.42, (w - right) * 1.2));
  if (siren) {
    const width = size * (siren.width / siren.height);
    const sp = { x: Math.min(w - width * 0.42, right + width * 0.44), y: h * 1.01 };
    const sway = f.still ? 0 : Math.sin(t / 1900) * 0.015;
    if (f.fx > 0) {
      const halo = aura(siren, "siren-solo", "#b56bff", 18);
      const scale = size / siren.height;
      c.save();
      c.globalCompositeOperation = "lighter";
      c.globalAlpha = (0.2 + fx.sing * 0.25 + temptation * 0.35) * f.fx;
      c.translate(sp.x, sp.y);
      c.rotate(sway);
      c.drawImage(halo, -(halo.width * scale) / 2, -halo.height * scale + 36 * scale, halo.width * scale, halo.height * scale);
      c.restore();
    }
    drawSprite(c, siren, sp.x, sp.y, size, { rot: sway, sy: 1 + (f.still ? 0 : Math.sin(t / 800) * 0.006 * (1 + fx.sing)) });
    // The light in her throat swells while she sings.
    glowDot(c, sp.x + (THROAT.x - 0.5) * width, sp.y - size * (1 - THROAT.y), size * 0.07, "#bfe6ff", (0.35 + fx.sing * 0.5 + temptation * 0.3) * (f.fx > 0 ? 1 : 0.6));
    fx.mouth = { x: sp.x + (LIPS.x - 0.5) * width, y: sp.y - size * (1 - LIPS.y) };
  } else {
    fx.mouth = { x: right + (w - right) * 0.4, y: h * 0.35 };
  }
}

/** The Siren's song: a violet ribbon from her lips into the lyre, carrying notes, and the wisps a miss sends back to her. */
function drawSong(f: SceneFrame, fx: SirenFx, L: Layout, temptation: number) {
  const { c, t, h } = f;
  const mouth = fx.mouth;
  if (f.fx > 0 && !f.still) {
    const target = { x: L.left + L.lyreW * 0.64, y: L.top + L.lyreH * 0.3 };
    const lift = h * 0.1;
    const amp = 10 + temptation * 26;
    const at = (u: number, r: number) => {
      // A quadratic arc that rises over the lyre's arm, rippling as it goes.
      const mx = (mouth.x + target.x) / 2, my = Math.min(mouth.y, target.y) - lift;
      const x = (1 - u) * (1 - u) * mouth.x + 2 * (1 - u) * u * mx + u * u * target.x;
      const y = (1 - u) * (1 - u) * mouth.y + 2 * (1 - u) * u * my + u * u * target.y;
      return { x, y: y + Math.sin(u * 8 - t / 360 + r * 1.7) * amp * Math.sin(u * Math.PI) };
    };
    c.save();
    c.globalCompositeOperation = "lighter";
    c.lineCap = "round";
    for (let r = 0; r < 3; r++) {
      c.strokeStyle = `rgba(185,115,255,${(0.1 + fx.sing * 0.16 + temptation * 0.1) * (1 - r * 0.22) * f.fx})`;
      c.lineWidth = 7 - r * 2;
      c.beginPath();
      for (let k = 0; k <= 36; k++) {
        const p = at(k / 36, r);
        if (k) c.lineTo(p.x, p.y);
        else c.moveTo(p.x, p.y);
      }
      c.stroke();
    }
    c.restore();
    if (Math.random() < 0.08 * f.fx * (0.4 + fx.sing)) {
      const p = at(0.05, 0), q = at(0.25, 0);
      fx.particles.emit({ kind: "glyph", glyph: Math.random() < 0.5 ? "♪" : "♫", x: p.x, y: p.y, vx: (q.x - p.x) * 2.2, vy: (q.y - p.y) * 2.2, life: 1.6, size: 12 + Math.random() * 6, color: "#c98cff", drag: 0.35, spin: (Math.random() - 0.5) * 1.2 });
    }
  }
  // A miss: a violet wisp is drawn from the string back to the Siren.
  for (const wisp of fx.wisps) {
    const k = clamp01((fx.real - wisp.born) / 900);
    const x = lerp(wisp.from.x, mouth.x, k), y = lerp(wisp.from.y, mouth.y, k) - Math.sin(k * Math.PI) * h * 0.15;
    glowDot(c, x, y, 26, "#c56bff", 0.8 * (1 - k * 0.5));
  }
}

function drawLyre(f: SceneFrame, s: SongState, fx: SirenFx, L: Layout, now: number, field: number) {
  const { c, t } = f;
  const lyre = sprite("lyre");
  // A dark field behind the lanes, so the gems read against the night.
  const pad = L.spacing * 0.6;
  const tl = along(L, 0, -0.02), tr = along(L, 3, -0.02), bl = along(L, 0, (L.keyY - L.strings[0].top.y) / (L.hitY - L.strings[0].top.y)), br = along(L, 3, (L.keyY - L.strings[3].top.y) / (L.hitY - L.strings[3].top.y));
  c.fillStyle = `rgba(5,7,22,${field})`;
  c.beginPath();
  c.moveTo(tl.x - pad * 0.7, tl.y);
  c.lineTo(tr.x + pad * 0.7, tr.y);
  c.lineTo(br.x + pad, br.y);
  c.lineTo(bl.x - pad, bl.y);
  c.closePath();
  c.fill();
  glowDot(c, L.cx, L.top + L.lyreH * 0.55, L.lyreH * 0.62, "#ffb347", 0.1);
  if (lyre) {
    if (f.fx > 0) {
      const halo = aura(lyre, "lyre", "#ffcf7a", 10);
      const scale = L.lyreH / lyre.height;
      c.globalCompositeOperation = "lighter";
      c.globalAlpha = 0.22 * f.fx;
      c.drawImage(halo, L.left - 20 * scale, L.top - 20 * scale, halo.width * scale, halo.height * scale);
      c.globalAlpha = 1;
      c.globalCompositeOperation = "source-over";
    }
    c.drawImage(lyre, L.left, L.top, L.lyreW, L.lyreH);
  }
  drawSong(f, fx, L, clamp01(s.temptation / 100));

  // The four strings, each vibrating and glowing after a strike.
  LANES.forEach((lane, i) => {
    const st = fx.strings[i];
    const top = L.strings[i].top, bottom = along(L, i, STRING_END);
    const lit = Math.max(st.glow, st.press * 0.6);
    const vibe = f.still ? 0 : st.amp * 9;
    const color = st.miss > 0.05 ? "#b46bff" : lane.color;
    const path = () => {
      c.beginPath();
      for (let k = 0; k <= 24; k++) {
        const u = k / 24;
        const d = vibe * Math.sin(Math.PI * u) * Math.sin(t * lane.freq * 13.8 + u * 0.4);
        const x = lerp(top.x, bottom.x, u) + d, y = lerp(top.y, bottom.y, u);
        if (k) c.lineTo(x, y);
        else c.moveTo(x, y);
      }
    };
    c.lineCap = "round";
    c.globalCompositeOperation = "lighter";
    for (const [width, alpha] of [[22, 0.1], [9, 0.28], [4, 0.85]] as const) {
      c.strokeStyle = color;
      c.globalAlpha = alpha * (0.45 + lit * 0.8) * (width > 4 ? Math.max(0.35, f.fx) : 1);
      c.lineWidth = width * (1 + lit * 0.5);
      path();
      c.stroke();
    }
    c.globalCompositeOperation = "source-over";
    c.globalAlpha = 0.45 + lit * 0.55;
    c.strokeStyle = "#fff6e0";
    c.lineWidth = 1.6;
    path();
    c.stroke();
    c.globalAlpha = 1;
    glowDot(c, top.x, top.y - 4, 12 + lit * 16, lane.color, 0.4 + lit * 0.6);
  });

  // The golden hit line, across all four lanes.
  const a = along(L, 0, 1), b = along(L, 3, 1);
  const left = a.x - L.spacing * 0.64, right = b.x + L.spacing * 0.64;
  c.globalCompositeOperation = "lighter";
  for (const [width, alpha] of [[30, 0.12], [12, 0.32], [5, 0.9], [2, 1]] as const) {
    c.strokeStyle = width === 2 ? "#fff3cc" : "#ffcf5a";
    c.globalAlpha = alpha * (0.8 + fx.beatFlash * 0.3);
    c.lineWidth = width;
    c.beginPath();
    c.moveTo(left, L.hitY);
    c.lineTo(right, L.hitY);
    c.stroke();
  }
  c.globalAlpha = 1;
  c.globalCompositeOperation = "source-over";
  for (const end of [left, right]) {
    c.fillStyle = "#ffe7a6";
    c.beginPath();
    c.moveTo(end, L.hitY - 9);
    c.lineTo(end + (end === left ? -12 : 12), L.hitY);
    c.lineTo(end, L.hitY + 9);
    c.closePath();
    c.fill();
  }
  // A target ring on each lane at the line.
  LANES.forEach((lane, i) => {
    const p = along(L, i, 1), press = fx.strings[i].press;
    glowDot(c, p.x, p.y, L.gem * (1.3 + press * 0.8), lane.color, 0.25 + press * 0.55);
    c.strokeStyle = withAlpha("#ffe3a0", 0.75 + press * 0.25);
    c.lineWidth = 2;
    c.beginPath();
    c.arc(p.x, p.y, L.gem * 1.12, 0, Math.PI * 2);
    c.stroke();
  });

  // Gems on their way down, drawn where the song clock says they are.
  const tutorialTravel = s.travel * 1.25;
  const showing = s.chart.filter(n => (!n.result || n.result === "miss") && n.at - now < (n.section ? s.travel : tutorialTravel) + 50 && now - n.at < 500);
  const chords = new Map<number, number[]>();
  for (const n of showing) {
    if (n.result) continue;
    chords.set(n.at, [...(chords.get(n.at) ?? []), n.lane]);
  }
  for (const [at, lanes] of chords) {
    if (lanes.length < 2) continue;
    const u = 1 - (at - now) / s.travel;
    if (u < 0.05 || u > 1.05) continue;
    const p = along(L, Math.min(...lanes), u), q = along(L, Math.max(...lanes), u);
    c.strokeStyle = "rgba(255,236,190,0.5)";
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(p.x, p.y);
    c.lineTo(q.x, q.y);
    c.stroke();
  }
  for (const n of showing) {
    const u = 1 - (n.at - now) / (n.section ? s.travel : tutorialTravel);
    if (u < 0) continue;
    const p = along(L, n.lane, u);
    const size = L.gem * lerp(0.62, 1.05, clamp01(u));
    const alpha = n.result === "miss" ? Math.max(0, 1 - (now - n.at) / 450) * 0.55 : clamp01(u * 5);
    drawGem(c, p.x, p.y, size, LANES[n.lane].color, LANES[n.lane].deep, alpha, n.result === "miss");
  }

  // Keycaps under the line.
  LANES.forEach((lane, i) => {
    const x = along(L, i, 1).x, size = L.gem * 1.85, press = fx.strings[i].press;
    c.save();
    c.translate(x, L.keyY + press * 3);
    if (press > 0.05) glowDot(c, 0, 0, size * 1.4, lane.color, press * 0.8);
    c.beginPath();
    c.roundRect(-size / 2, -size / 2, size, size, size * 0.22);
    c.fillStyle = "rgba(12,9,16,0.88)";
    c.fill();
    c.fillStyle = withAlpha(lane.color, 0.16 + press * 0.4);
    c.fill();
    c.strokeStyle = lane.color;
    c.lineWidth = 2.5;
    c.stroke();
    c.fillStyle = "#fff4dc";
    c.font = `700 ${Math.round(size * 0.5)}px "Cinzel Variable", "Cinzel", serif`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(fx.keys[i] ?? lane.key, 0, 2, size * 1.45);
    c.restore();
  });

  // Judgement words rise over the line.
  for (const p of fx.pops) {
    const k = (fx.real - p.born) / 620;
    const at = along(L, p.lane, 1);
    c.save();
    c.globalAlpha = f.still ? 1 - Math.max(0, k - 0.6) / 0.4 : k < 0.1 ? k / 0.1 : 1 - Math.max(0, k - 0.5) / 0.5;
    c.translate(at.x, L.hitY - L.gem * 2.1 - (f.still ? 0 : k * 18));
    const pop = p.big && !f.still ? 1 + 0.3 * (1 - Math.min(1, k * 6)) : 1;
    c.scale(pop, pop);
    c.font = `700 ${Math.round(L.gem * (p.big ? 0.95 : 0.78))}px "Cinzel Variable", "Cinzel", serif`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.lineWidth = 4;
    c.strokeStyle = "rgba(10,6,0,0.8)";
    const word = p.text.toUpperCase();
    c.strokeText(word, 0, 0);
    c.shadowColor = p.color;
    c.shadowBlur = 12;
    c.fillStyle = p.color;
    c.fillText(word, 0, 0);
    if (p.big) {
      // Wave crests either side of PERFECT.
      const half = c.measureText(word).width / 2 + L.gem * 0.5;
      for (const side of [-1, 1]) waveCrest(c, side * half, 0, side, L.gem * 0.7, p.color);
    }
    c.restore();
  }
}

/** A small breaking wave, curling away from the word (the HUD's crest, drawn on canvas). */
function waveCrest(c: CanvasRenderingContext2D, x: number, y: number, side: number, size: number, color: string) {
  c.save();
  c.translate(x, y);
  c.scale(side, 1);
  c.strokeStyle = color;
  c.fillStyle = color;
  c.lineCap = "round";
  c.lineJoin = "round";
  c.lineWidth = Math.max(1.5, size * 0.12);
  // The swell rises away from the word and curls over at its crest.
  c.beginPath();
  c.moveTo(0, size * 0.55);
  c.bezierCurveTo(size * 0.55, size * 0.6, size * 1.05, size * 0.2, size * 1.1, -size * 0.25);
  c.bezierCurveTo(size * 1.14, -size * 0.6, size * 0.8, -size * 0.8, size * 0.55, -size * 0.6);
  c.bezierCurveTo(size * 0.38, -size * 0.45, size * 0.5, -size * 0.2, size * 0.7, -size * 0.3);
  c.stroke();
  // A smaller crest trailing behind, and spray.
  c.lineWidth = Math.max(1, size * 0.08);
  c.beginPath();
  c.moveTo(size * 0.25, size * 0.5);
  c.quadraticCurveTo(size * 0.5, size * 0.2, size * 0.72, size * 0.25);
  c.stroke();
  for (const [sx, sy, r] of [[1.32, -0.55, 0.07], [1.42, -0.2, 0.05]] as const) {
    c.beginPath();
    c.arc(size * sx, size * sy, size * r, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}

function drawGem(c: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, deep: string, alpha: number, cracked: boolean) {
  if (alpha <= 0) return;
  c.save();
  c.globalCompositeOperation = "lighter";
  glowDot(c, x, y, r * 2.3, color, 0.5 * alpha);
  c.globalCompositeOperation = "source-over";
  c.globalAlpha = alpha;
  // The gold setting.
  const rim = c.createLinearGradient(x, y - r, x, y + r);
  rim.addColorStop(0, "#fff0bd");
  rim.addColorStop(0.5, "#c7913d");
  rim.addColorStop(1, "#6a4413");
  c.fillStyle = rim;
  c.beginPath();
  c.arc(x, y, r * 1.14, 0, Math.PI * 2);
  c.fill();
  // The stone, lit from the upper left and cut in six facets.
  const stone = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.08, x, y, r);
  stone.addColorStop(0, "#ffffff");
  stone.addColorStop(0.28, color);
  stone.addColorStop(0.85, deep);
  stone.addColorStop(1, "#050308");
  c.fillStyle = stone;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = "rgba(255,255,255,0.32)";
  c.lineWidth = 1;
  c.beginPath();
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
    c.moveTo(x, y);
    c.lineTo(x + Math.cos(a) * r * 0.86, y + Math.sin(a) * r * 0.86);
  }
  c.stroke();
  if (cracked) {
    c.strokeStyle = "rgba(20,0,30,0.85)";
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(x - r * 0.6, y - r * 0.2);
    c.lineTo(x, y + r * 0.1);
    c.lineTo(x + r * 0.5, y - r * 0.45);
    c.stroke();
  }
  c.restore();
}
