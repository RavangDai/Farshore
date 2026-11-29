"use client";
import { useEffect, useRef, useState } from "react";
import { songBeat, type Action, type SongState } from "../../../lib/encounters/mythic";
import { environmentUrl, spriteUrl } from "../../../lib/assets/manifest";
import { imageFor, sprite, useTrialAssets } from "../../../lib/assets/preload";
import {
  EdgeWatch,
  Particles,
  Shake,
  aura,
  cachedLayer,
  clamp01,
  drawCover,
  drawSprite,
  glowDot,
  hash,
  lerp,
  useSceneLoop,
  withAlpha,
  type SceneFrame,
  type SceneQuality,
} from "../../../lib/render/scene-kit";

/**
 * Sirens' Passage: a moonlit strait, three sirens on the rocks, and a golden
 * lyre with four luminous strings in the foreground.
 *
 * Everything here is presentation of the engine's own state (`SongState`):
 * which note is sounding, which string the player struck, the temptation
 * gauge and the round. The four strings are real buttons laid over the lyre,
 * so they are reachable by touch, pointer, keyboard focus and screen readers;
 * A / S / D / F still play them from anywhere (handled by the round).
 */

export const LANES = [
  { name: "Red", key: "A", color: "#ff5b4f", deep: "#7a1410", freq: 0.018 },
  { name: "Blue", key: "S", color: "#4fb0ff", deep: "#0d3a78", freq: 0.023 },
  { name: "Green", key: "D", color: "#3fe08e", deep: "#0b5a33", freq: 0.028 },
  { name: "Gold", key: "F", color: "#ffcf52", deep: "#7a5208", freq: 0.034 },
] as const;

const PEGS = [0.365, 0.462, 0.552, 0.646];
const LYRE_ASPECT = 285 / 340;

/** Where the lyre, its strings and its medallions sit for a canvas of w x h. */
export function lyreLayout(w: number, h: number) {
  const lyreH = Math.min(h * 0.74, (w * 0.94) / LYRE_ASPECT);
  const lyreW = lyreH * LYRE_ASPECT;
  const cx = w / 2;
  const bottom = h + lyreH * 0.06;
  const top = bottom - lyreH;
  const left = cx - lyreW / 2;
  const at = (fx: number, fy: number) => ({ x: left + fx * lyreW, y: top + fy * lyreH });
  const strings = PEGS.map(p => ({ top: at(p, 0.205), bottom: at(0.5 + (p - 0.5) * 1.38, 0.735) }));
  const r = lyreH * 0.058;
  const medallions = strings.map(s => ({ x: s.bottom.x, y: top + 0.815 * lyreH, r }));
  const spacing = strings[1].bottom.x - strings[0].bottom.x;
  return { lyreH, lyreW, cx, top, bottom, left, strings, medallions, spacing };
}

type Ripple = { x: number; y: number; born: number; color: string; size: number };

/** The singer assigned to each lane, so the same siren always sings the same note. */
const SINGER = [0, 1, 2, 1];

export function SirensScene({
  state,
  active,
  paused,
  still,
  effects,
  quality,
  act,
  onReady,
}: {
  state: SongState;
  active: boolean;
  paused: boolean;
  still: boolean;
  effects: number;
  quality: SceneQuality;
  act: (action: Action) => void;
  onReady?: () => void;
}) {
  useTrialAssets("sirens");
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef(state);
  latest.current = state;
  const [box, setBox] = useState({ w: 1600, h: 900 });
  const host = useRef<HTMLDivElement>(null);

  // Lay the string buttons out over the canvas whenever the scene resizes.
  useEffect(() => {
    const node = host.current;
    if (!node) return;
    const measure = () => {
      const r = node.getBoundingClientRect();
      if (r.height > 0) setBox({ w: (900 * r.width) / r.height, h: 900 });
    };
    measure();
    const o = new ResizeObserver(measure);
    o.observe(node);
    return () => o.disconnect();
  }, []);

  // Per-scene animation state, kept out of React.
  const fx = useRef({
    particles: new Particles(420),
    shake: new Shake(),
    edges: new EdgeWatch(),
    ripples: [] as Ripple[],
    strings: LANES.map(() => ({ amp: 0, glow: 0, wrong: 0, pressed: 0 })),
    singers: [0, 0, 0],
    singerColor: ["#b48cff", "#b48cff", "#b48cff"],
    sung: -1,
    sungRound: -1,
    wave: 0,
    waveColor: "#ffd98a",
    surge: 0,
  });

  useSceneLoop(canvas, { paused, still, effects, quality }, frame => drawSirens(frame, latest.current, fx.current), onReady);

  const layout = lyreLayout(box.w, box.h);
  const s = state;
  const melody = s.notes.filter(n => !n.rest);
  const beat = songBeat(s);
  const index = Math.floor(s.timer / beat);
  const sounding = s.phase === "listen" && index < s.notes.length && s.timer % beat < beat * 0.7 && !s.notes[index].rest;
  const choosing = s.phase === "rest" && !!s.decision && !s.decision.choice && !s.decision.failed && s.timer >= 1700;
  const phaseLabel = s.phase === "listen" ? "Listen" : s.phase === "reply" ? "Your reply" : choosing ? "The Sirens choose a song" : "The ship rows on";
  const target = s.practice ? 1 : 5;
  const left = s.phase === "reply" ? Math.ceil(Math.max(0, (s.notes.length + 2) * beat * 1.6 - s.timer) / 1000) : null;

  return (
    <div ref={host} className="sc-scene sc-sirens" data-phase={s.phase}>
      <canvas ref={canvas} className="sc-canvas" aria-hidden="true" />

      <div className="sc-top sc-sirens-top">
        <div className="sc-rounds" aria-label={`Melody ${s.round}. ${s.successes} of ${target} echoed true.`}>
          <span className="sc-label">Melody {Math.min(s.round, target)} / {target}</span>
          <span className="sc-pips" aria-hidden="true">
            {Array.from({ length: target }, (_, i) => (
              <i key={i} data-on={i < s.successes || undefined} data-now={i === s.successes || undefined} />
            ))}
          </span>
        </div>

        <div className="sc-sirens-phase" aria-live="polite">
          <ol className="sc-sequence" aria-label={s.phase === "listen" ? "Melody being sung" : `${s.entered.length} of ${melody.length} notes echoed`}>
            {(s.phase === "listen" ? s.notes : melody).map((n, i) => {
              const lane = s.phase === "listen" ? n.lane : s.entered[i];
              const shown = s.phase === "listen" ? i <= index : i < s.entered.length;
              const wrong = s.phase !== "listen" && i < s.entered.length && s.entered[i] !== melody[i].lane;
              return (
                <li
                  key={i}
                  data-rest={(s.phase === "listen" && n.rest) || undefined}
                  data-now={(s.phase === "listen" && i === index) || (s.phase === "reply" && i === s.entered.length) || undefined}
                  data-wrong={wrong || undefined}
                  style={shown && lane !== undefined && !(s.phase === "listen" && n.rest) ? { color: LANES[lane].color } : undefined}
                >
                  {s.phase === "listen" ? (n.rest ? "·" : shown ? "♪" : "◦") : i < s.entered.length ? "♪" : "?"}
                </li>
              );
            })}
          </ol>
          <span className="sc-chip" data-phase={s.phase}>
            {phaseLabel}
            {left !== null && <small>{left}s</small>}
          </span>
          {s.combo >= 2 && <span className="sc-streak">Echo streak × {s.combo}</span>}
        </div>

        <div className="sc-temptation" data-high={s.temptation >= 60 || undefined}>
          <span className="sc-label">Temptation</span>
          <span className="sc-gauge" role="meter" aria-label="Temptation" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, s.temptation)}>
            <i style={{ width: `${Math.min(100, s.temptation)}%` }} />
          </span>
          <b>{Math.min(100, s.temptation)}%</b>
        </div>
      </div>

      <div className="sc-strings" role="group" aria-label="Lyre strings">
        {LANES.map((lane, i) => {
          const st = layout.strings[i], md = layout.medallions[i];
          const x = st.bottom.x - layout.spacing / 2;
          const y = st.top.y;
          const lit = (sounding && s.notes[index].lane === i) || (s.phase === "reply" && s.flash > 0 && s.lastLane === i);
          return (
            <button
              key={lane.name}
              className="sc-string"
              data-lit={lit || undefined}
              disabled={!active || s.phase !== "reply"}
              style={{
                left: `${(x / box.w) * 100}%`,
                top: `${(y / box.h) * 100}%`,
                width: `${(layout.spacing / box.w) * 100}%`,
                height: `${((md.y + md.r - y) / box.h) * 100}%`,
              }}
              aria-label={`${lane.name} string, lane ${i + 1}, key ${lane.key}`}
              onPointerDown={e => {
                e.preventDefault();
                fx.current.strings[i].pressed = 1;
                act({ type: "note", lane: i });
              }}
              onKeyDown={e => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  fx.current.strings[i].pressed = 1;
                  act({ type: "note", lane: i });
                }
              }}
            />
          );
        })}
      </div>
      <p className="sr-only" aria-live="polite">
        {sounding ? `${LANES[s.notes[index].lane].name}, key ${LANES[s.notes[index].lane].key}` : ""}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

type SirenFx = {
  particles: Particles;
  shake: Shake;
  edges: EdgeWatch;
  ripples: Ripple[];
  strings: { amp: number; glow: number; wrong: number; pressed: number }[];
  singers: number[];
  singerColor: string[];
  sung: number;
  sungRound: number;
  wave: number;
  waveColor: string;
  surge: number;
};

/** The painting's moon and horizon, as fractions of the plate. */
const MOON = { x: 0.885, y: 0.075 };
const HORIZON = 0.47;

function drawSirens(f: SceneFrame, s: SongState, fx: SirenFx) {
  const { c, w, h, t, dt } = f;
  const layout = lyreLayout(w, h);
  const beat = songBeat(s);
  const index = Math.floor(s.timer / beat);
  const sounding = s.phase === "listen" && index < s.notes.length && s.timer % beat < beat * 0.7 && !s.notes[index].rest;
  const sungLane = sounding ? s.notes[index].lane : -1;

  // --- Events from the engine --------------------------------------------
  if (sounding && (fx.sung !== index || fx.sungRound !== s.round)) {
    fx.sung = index;
    fx.sungRound = s.round;
    const st = fx.strings[sungLane];
    st.amp = 1;
    st.glow = 1;
    const singer = SINGER[sungLane];
    fx.singers[singer] = 1;
    fx.singerColor[singer] = LANES[sungLane].color;
    const sp = sirenSpots(w, h)[singer];
    fx.ripples.push({ x: sp.x, y: sp.y + 6, born: t, color: LANES[sungLane].color, size: 1 });
    // A thread of notes from the singer to the string.
    const target = layout.strings[sungLane];
    fx.particles.burst(7, f.fx, i => ({
      kind: "glyph",
      glyph: i % 3 ? "♪" : "♫",
      x: sp.x + (Math.random() - 0.5) * 20,
      y: sp.y - sp.size * 0.78,
      vx: (target.top.x - sp.x) * (0.55 + Math.random() * 0.25),
      vy: (target.top.y + 120 - (sp.y - sp.size * 0.78)) * (0.5 + Math.random() * 0.2) - 60,
      life: 1.4 + Math.random() * 0.4,
      size: 13 + Math.random() * 8,
      drag: 0.6,
      color: LANES[sungLane].color,
      spin: (Math.random() - 0.5) * 1.5,
    }));
  }
  const entered = fx.edges.rise("entered", s.phase === "reply" ? s.entered.length : 0);
  if (entered > 0 && s.entered.length > 0) {
    const i = s.entered.length - 1;
    const lane = s.entered[i];
    const melody = s.notes.filter(n => !n.rest);
    const right = melody[i]?.lane === lane;
    const st = fx.strings[lane];
    st.amp = right ? 1.15 : 0.8;
    st.glow = 1;
    st.wrong = right ? 0 : 1;
    const md = layout.medallions[lane];
    fx.ripples.push({ x: md.x, y: h * 0.62, born: t, color: right ? LANES[lane].color : "#d24dff", size: 1.6 });
    fx.particles.burst(right ? 16 : 10, f.fx, () => {
      const along = Math.random();
      const sx = lerp(layout.strings[lane].top.x, layout.strings[lane].bottom.x, along);
      const sy = lerp(layout.strings[lane].top.y, layout.strings[lane].bottom.y, along);
      return { kind: "spark", x: sx, y: sy, vx: (Math.random() - 0.5) * 160, vy: -40 - Math.random() * 120, life: 0.5 + Math.random() * 0.5, size: 5 + Math.random() * 6, color: right ? LANES[lane].color : "#d24dff", drag: 1.5 };
    });
    fx.particles.burst(right ? 3 : 0, f.fx, k => ({ kind: "glyph", glyph: "♪", x: md.x, y: md.y - md.r, vx: (k - 1) * 40, vy: -170, life: 1.1, size: 14, color: LANES[lane].color, drag: 0.4 }));
    if (!right) {
      fx.surge = 1;
      fx.shake.add(0.25);
    }
  }
  if (fx.edges.rise("success", s.successes) > 0) {
    fx.wave = 1;
    fx.waveColor = "#ffd98a";
  }
  if (fx.edges.rise("misses", s.misses) > 0) {
    fx.wave = 1;
    fx.waveColor = "#d24dff";
    fx.surge = 1;
    fx.shake.add(0.45);
  }
  // The newest reply flash from the engine also re-kicks the string, so
  // a key press always shows on the lyre even before the edge is seen.
  if (s.phase === "reply" && s.flash > 200 && s.lastLane >= 0) fx.strings[s.lastLane].glow = Math.max(fx.strings[s.lastLane].glow, 0.9);

  // --- Decay -------------------------------------------------------------
  for (const st of fx.strings) {
    st.amp *= Math.exp(-dt * 2.6);
    st.glow = Math.max(0, st.glow - dt * 1.4);
    st.wrong = Math.max(0, st.wrong - dt * 1.6);
    st.pressed = Math.max(0, st.pressed - dt * 5);
  }
  for (let i = 0; i < fx.singers.length; i++) fx.singers[i] = Math.max(0, fx.singers[i] - dt * 1.1);
  fx.wave = Math.max(0, fx.wave - dt * 0.6);
  fx.surge = Math.max(0, fx.surge - dt * 0.9);
  fx.particles.update(dt);
  fx.ripples = fx.ripples.filter(r => t - r.born < 2600);

  const shake = fx.shake.offset(t, dt || 0.016, f.still ? 0 : 1, 10);
  const temptation = clamp01(s.temptation / 100);

  c.save();
  c.translate(shake.x, shake.y);

  // --- Sky, sea and coast ------------------------------------------------
  const plate = imageFor(environmentUrl("sirens"));
  const drift = f.still ? 0 : Math.sin(t / 9000) * 0.012;
  const zoom = 1.08;
  const plateBox = { x: -20, y: -20, w: w + 40, h: h + 40 };
  if (plate) drawCover(c, plate, plateBox.x, plateBox.y, plateBox.w, plateBox.h, 0.55 + drift, 0.46, zoom);
  else {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#0a1630");
    g.addColorStop(0.5, "#13294d");
    g.addColorStop(1, "#050b18");
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  }
  const map = plateMap(plate, plateBox, 0.55 + drift, 0.46, zoom);

  // Moon halo, breathing.
  const moon = map(MOON.x, MOON.y);
  const breathe = f.still ? 0.5 : 0.5 + Math.sin(t / 1600) * 0.5;
  c.globalCompositeOperation = "lighter";
  glowDot(c, moon.x, moon.y, 150 + breathe * 30, "#9fc4ff", 0.35 * (0.6 + f.fx * 0.4));
  glowDot(c, moon.x, moon.y, 60, "#e8f2ff", 0.4);
  c.globalCompositeOperation = "source-over";

  // Moonlight on the water: a broken column of glints under the moon.
  if (f.fx > 0) {
    const horizonY = map(0, HORIZON).y;
    c.globalCompositeOperation = "lighter";
    for (let i = 0; i < 46; i++) {
      const k = i / 46;
      const y = lerp(horizonY + 6, h * 0.8, k * k);
      const width = lerp(18, 190, k) * (0.4 + hash(i * 3.1) * 0.8);
      const flicker = f.still ? 0.6 : 0.5 + 0.5 * Math.sin(t / (260 + hash(i) * 400) + i * 1.7);
      const x = Math.min(w * 0.78, moon.x) + (hash(i * 7.7) - 0.5) * lerp(40, 260, k) + (f.still ? 0 : Math.sin(t / 2200 + i) * 8 * k);
      c.globalAlpha = (0.06 + flicker * 0.16) * (1 - k * 0.5) * f.fx;
      c.fillStyle = "#cfe2ff";
      c.beginPath();
      c.ellipse(x, y, width / 2, lerp(0.8, 2.4, k), 0, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
    c.globalCompositeOperation = "source-over";
  }

  // Sound on the water: rings spreading from each note.
  for (const r of fx.ripples) {
    const age = (t - r.born) / 2600;
    for (let k = 0; k < 3; k++) {
      const a = age - k * 0.12;
      if (a <= 0) continue;
      const rx = (40 + a * 520) * r.size * 0.6;
      c.globalAlpha = (1 - a) * 0.55 * (k === 0 ? 1 : 0.5);
      c.strokeStyle = r.color;
      c.lineWidth = 2.2 - a * 1.6;
      c.beginPath();
      c.ellipse(r.x, r.y, rx, rx * 0.16, 0, 0, Math.PI * 2);
      c.stroke();
    }
  }
  c.globalAlpha = 1;

  // A wave of light across the sea when a melody resolves.
  if (fx.wave > 0) {
    const k = 1 - fx.wave;
    const y = lerp(h * 0.95, map(0, HORIZON).y, k);
    const g = c.createLinearGradient(0, y - 40, 0, y + 40);
    g.addColorStop(0, withAlpha(fx.waveColor, 0));
    g.addColorStop(0.5, withAlpha(fx.waveColor, 0.35 * fx.wave));
    g.addColorStop(1, withAlpha(fx.waveColor, 0));
    c.globalCompositeOperation = "lighter";
    c.fillStyle = g;
    c.fillRect(0, y - 40, w, 80);
    c.globalCompositeOperation = "source-over";
  }

  // The ship, far off, waiting for the passage.
  const ship = sprite("ship");
  if (ship) {
    const bob = f.still ? 0 : Math.sin(t / 1300) * 4;
    const sx = w * 0.255, sy = h * 0.69 + bob;
    c.globalAlpha = 0.9;
    drawSprite(c, ship, sx, sy, h * 0.15, { rot: f.still ? 0 : Math.sin(t / 1700) * 0.03, flip: true });
    c.globalAlpha = 1;
    // Wake and the stern lantern.
    c.globalAlpha = 0.25;
    c.fillStyle = "#cfe0ff";
    c.beginPath();
    c.ellipse(sx, sy - 4, h * 0.08, 4, 0, 0, Math.PI * 2);
    c.fill();
    c.globalAlpha = 1;
    glowDot(c, sx - h * 0.06, sy - h * 0.05, 18, "#ffb763", 0.6);
  }

  // Drifting mist between the coast and the sirens.
  drawMist(f, 0.42 + temptation * 0.25);

  // The sirens on their rocks.
  const siren = sprite("siren");
  const spots = sirenSpots(w, h);
  spots.forEach((sp, i) => {
    if (!siren) return;
    const sing = fx.singers[i];
    const sway = f.still ? 0 : Math.sin(t / (1700 + i * 230) + i * 2) * 0.02;
    const rise = sing * 6;
    // Foam where the rock meets the sea.
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2 + (f.still ? 0 : t / 1600 + i);
      glowDot(c, sp.x + Math.cos(a) * sp.size * 0.32, sp.y + Math.sin(a) * sp.size * 0.05, sp.size * 0.07, "#cfe0ff", 0.25 * f.fx);
    }
    const glowColor = sing > 0 ? fx.singerColor[i] : "#b48cff";
    const haloAlpha = Math.max(sing, temptation * 0.6) * f.fx;
    if (haloAlpha > 0.02) {
      const a = aura(siren, "siren", glowColor, 14);
      const scale = sp.size / siren.height;
      c.globalCompositeOperation = "lighter";
      c.globalAlpha = haloAlpha * 0.8;
      const aw = a.width * scale, ah = a.height * scale;
      c.save();
      c.translate(sp.x, sp.y - rise);
      if (sp.flip) c.scale(-1, 1);
      c.rotate(sway);
      c.drawImage(a, -aw / 2, -ah + 28 * scale, aw, ah);
      c.restore();
      c.globalCompositeOperation = "source-over";
      c.globalAlpha = 1;
    }
    drawSprite(c, siren, sp.x, sp.y - rise, sp.size, { flip: sp.flip, rot: sway, sy: 1 + (f.still ? 0 : Math.sin(t / 900 + i) * 0.008) });
    // Her song, visible: a voice glow at the mouth while she sings.
    if (sing > 0) glowDot(c, sp.x + (sp.flip ? 1 : -1) * sp.size * 0.18, sp.y - rise - sp.size * 0.83, 26 + sing * 26, glowColor, sing * 0.8);
  });

  // Temptation tints the night violet at the edges.
  if (temptation > 0.02 || fx.surge > 0) {
    const g = c.createRadialGradient(w / 2, h * 0.55, h * 0.3, w / 2, h * 0.55, h * 1.05);
    g.addColorStop(0, "rgba(160,40,200,0)");
    g.addColorStop(1, `rgba(160,40,200,${Math.min(0.55, temptation * 0.4 + fx.surge * 0.25)})`);
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  }

  // Readability: darken behind the lyre and under the HUD.
  const shade = c.createLinearGradient(0, 0, 0, h);
  shade.addColorStop(0, "rgba(3,8,20,0.55)");
  shade.addColorStop(0.2, "rgba(3,8,20,0)");
  shade.addColorStop(0.62, "rgba(3,8,20,0)");
  shade.addColorStop(1, "rgba(3,8,20,0.6)");
  c.fillStyle = shade;
  c.fillRect(0, 0, w, h);

  // --- The lyre ------------------------------------------------------------
  drawLyre(f, s, fx, layout, sungLane);

  fx.particles.draw(c);
  c.restore();
}

function plateMap(plate: HTMLImageElement | null, box: { x: number; y: number; w: number; h: number }, fx: number, fy: number, zoom: number) {
  const pw = plate?.width ?? 1672, ph = plate?.height ?? 941;
  const scale = Math.max(box.w / pw, box.h / ph) * zoom;
  const sw = box.w / scale, sh = box.h / scale;
  const sx = Math.max(0, Math.min(pw - sw, pw * fx - sw / 2));
  const sy = Math.max(0, Math.min(ph - sh, ph * fy - sh / 2));
  return (u: number, v: number) => ({ x: box.x + (u * pw - sx) * scale, y: box.y + (v * ph - sy) * scale });
}

function sirenSpots(w: number, h: number) {
  return [
    { x: w * 0.085, y: h * 0.84, size: h * 0.29, flip: true },
    { x: w * 0.815, y: h * 0.63, size: h * 0.2, flip: false },
    { x: w * 0.93, y: h * 0.83, size: h * 0.3, flip: false },
  ];
}

function drawMist(f: SceneFrame, strength: number) {
  const { c, w, h, t } = f;
  if (f.fx <= 0) return;
  const layer = cachedLayer("sirens-mist-2", 1024, 320, (g, lw, lh) => {
    for (let i = 0; i < 30; i++) {
      const r = 50 + hash(i * 9.7) * 80;
      const x = hash(i * 5.1) * lw, y = r + 10 + hash(i * 2.3) * (lh - 2 * r - 20);
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, "rgba(200,215,255,0.2)");
      grad.addColorStop(1, "rgba(200,215,255,0)");
      g.fillStyle = grad;
      g.fillRect(x - r, y - r, r * 2, r * 2);
      // Wrap so the strip tiles.
      g.save();
      g.translate(-lw, 0);
      g.fillStyle = grad;
      g.fillRect(x - r, y - r, r * 2, r * 2);
      g.restore();
    }
  });
  c.save();
  c.globalAlpha = strength * f.fx;
  for (const [speed, y, scale] of [[0.012, h * 0.48, 1.1], [0.022, h * 0.6, 1.4]] as const) {
    const lw = w * scale, lh = h * 0.3 * scale;
    const off = ((f.still ? 0 : t * speed) % lw + lw) % lw;
    c.drawImage(layer, -off, y - lh / 2, lw, lh);
    c.drawImage(layer, lw - off, y - lh / 2, lw, lh);
  }
  c.restore();
}

function drawLyre(f: SceneFrame, s: SongState, fx: SirenFx, L: ReturnType<typeof lyreLayout>, sungLane: number) {
  const { c, t } = f;
  const lyre = sprite("lyre");
  const replying = s.phase === "reply";

  // A warm pool of light the lyre stands in.
  c.globalCompositeOperation = "lighter";
  glowDot(c, L.cx, L.top + L.lyreH * 0.55, L.lyreH * 0.62, "#ffb347", 0.14 + (replying ? 0.06 : 0));
  c.globalCompositeOperation = "source-over";

  if (lyre) {
    if (f.fx > 0) {
      const halo = aura(lyre, "lyre", "#ffcf7a", 10);
      const scale = L.lyreH / lyre.height;
      c.globalCompositeOperation = "lighter";
      c.globalAlpha = 0.28 + (replying ? 0.12 : 0);
      c.drawImage(halo, L.left - 20 * scale, L.top - 20 * scale, halo.width * scale, halo.height * scale);
      c.globalAlpha = 1;
      c.globalCompositeOperation = "source-over";
    }
    c.drawImage(lyre, L.left, L.top, L.lyreW, L.lyreH);
  } else {
    // Until the lyre's pixels arrive, a bronze outline keeps the strings framed.
    c.strokeStyle = "#b8873c";
    c.lineWidth = 14;
    c.strokeRect(L.left + L.lyreW * 0.2, L.top + L.lyreH * 0.18, L.lyreW * 0.6, L.lyreH * 0.55);
  }

  // Strings: a standing wave whose amplitude decays after each pluck.
  fx.strings.forEach((st, i) => {
    const lane = LANES[i];
    const { top, bottom } = L.strings[i];
    const lit = Math.max(st.glow, sungLane === i ? 1 : 0);
    const ready = replying ? 0.25 : 0;
    const vibe = f.still ? 0 : st.amp * 9;
    const color = st.wrong > 0.05 ? "#d24dff" : lane.color;
    const steps = 22;
    const path = () => {
      c.beginPath();
      for (let k = 0; k <= steps; k++) {
        const u = k / steps;
        const env = Math.sin(Math.PI * u);
        const d = vibe * env * Math.sin(t * lane.freq * 6.2832 * 2.2 + u * 0.4) + vibe * 0.35 * Math.sin(Math.PI * 2 * u) * Math.sin(t * lane.freq * 6.2832 * 4.4);
        const x = lerp(top.x, bottom.x, u) + d;
        const y = lerp(top.y, bottom.y, u);
        if (k) c.lineTo(x, y);
        else c.moveTo(x, y);
      }
    };
    c.lineCap = "round";
    c.globalCompositeOperation = "lighter";
    for (const [width, alpha] of [[26, 0.12], [11, 0.32], [5, 0.85]] as const) {
      c.strokeStyle = color;
      c.globalAlpha = alpha * (0.35 + ready + lit * 0.9) * (width > 4 ? Math.max(0.3, f.fx) : 1);
      c.lineWidth = width * (1 + lit * 0.5);
      path();
      c.stroke();
    }
    c.globalCompositeOperation = "source-over";
    c.strokeStyle = "#fff6e0";
    c.globalAlpha = 0.45 + lit * 0.55;
    c.lineWidth = 2;
    path();
    c.stroke();
    c.globalAlpha = 1;
    // Peg glow at the yoke.
    glowDot(c, top.x, top.y - 6, 14 + lit * 16, lane.color, 0.4 + lit * 0.6);
  });

  // Medallions: enamel set in bronze, lettered with the key and lane.
  L.medallions.forEach((m, i) => {
    const lane = LANES[i];
    const st = fx.strings[i];
    const lit = Math.max(st.glow, sungLane === i ? 1 : 0);
    const press = 1 - st.pressed * 0.08;
    const r = m.r * press;
    c.save();
    c.translate(m.x, m.y);
    if (lit > 0.02) {
      c.globalCompositeOperation = "lighter";
      glowDot(c, 0, 0, r * (2.4 + lit), st.wrong > 0.05 ? "#d24dff" : lane.color, 0.5 * lit);
      c.globalCompositeOperation = "source-over";
    }
    // Bronze ring.
    const ring = c.createLinearGradient(0, -r, 0, r);
    ring.addColorStop(0, "#f3d58e");
    ring.addColorStop(0.5, "#a8732c");
    ring.addColorStop(1, "#5a3812");
    c.fillStyle = ring;
    c.beginPath();
    c.arc(0, 0, r * 1.14, 0, Math.PI * 2);
    c.fill();
    // Enamel.
    const enamel = c.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r);
    enamel.addColorStop(0, withAlpha(lane.color, 1));
    enamel.addColorStop(0.7, lane.deep);
    enamel.addColorStop(1, "#05060a");
    c.fillStyle = enamel;
    c.globalAlpha = s.phase === "reply" || lit > 0.1 ? 1 : 0.7;
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.fill();
    c.globalAlpha = 1;
    // Lettering.
    c.fillStyle = "#fff8ea";
    c.shadowColor = "rgba(0,0,0,0.6)";
    c.shadowBlur = 4;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = `700 ${Math.round(r * 0.78)}px "Cinzel Variable", "Cinzel", serif`;
    c.fillText(lane.key, 0, -r * 0.2);
    c.font = `600 ${Math.round(r * 0.48)}px "Cinzel Variable", "Cinzel", serif`;
    c.fillText(String(i + 1), 0, r * 0.45);
    c.shadowBlur = 0;
    c.restore();
  });
}
