"use client";
import { useEffect, useRef } from "react";
import type { TrialId } from "../../lib/arcade/arcade";
import { SPRITE_POINTS, SPRITES, environmentUrl, type SpriteId } from "../../lib/assets/manifest";
import { imageFor, sprite } from "../../lib/assets/preload";
import {
  boltPath,
  clamp01,
  drawCover,
  easeInOut,
  easeOut,
  glowDot,
  hash,
  lerp,
  strokeBolt,
  useSceneLoop,
  type SceneFrame,
  type SceneQuality,
} from "../../lib/render/scene-kit";

/**
 * The opening film of a trial: about three seconds that play over the round's
 * own countdown, so they cost the player no extra time. Each trial has its own
 * choreography, built from its sprites, its painted environment and particles,
 * never a still image held on screen.
 *
 * Loading is real: while the trial's images or its scene are not ready the
 * film holds on its first beat and shows the true progress, and the round's
 * countdown waits with it. Once ready the player can skip straight to a short
 * count. With reduced motion the film is a single composed frame.
 */

export const CINEMATIC_MS = 3000;

type Beat = (f: SceneFrame, k: number) => void;

export function TrialCinematic({
  id,
  clock: readClock,
  ready,
  progress,
  still,
  effects,
  quality,
  chapter,
  title,
  rival,
  detail,
  taunt,
  controls,
  count,
  onSkip,
  seeThrough = false,
}: {
  id: TrialId;
  /** Milliseconds into the film, read every frame (the countdown's own clock). */
  clock: () => number;
  ready: boolean;
  progress: number;
  still: boolean;
  effects: number;
  quality: SceneQuality;
  chapter: string;
  title: string;
  rival: string;
  detail: string;
  taunt?: string;
  controls: string;
  count: number;
  onSkip: () => void;
  /** The scene plays its own opening behind the film: draw only the letterbox and the copy. */
  seeThrough?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const clock = useRef(readClock);
  clock.current = readClock;
  const skip = useRef<HTMLButtonElement>(null);
  useSceneLoop(canvas, { paused: false, still: false, effects, quality }, f => {
    const k = still ? 1 : clamp01(clock.current() / CINEMATIC_MS);
    const { c, w, h } = f;
    if (seeThrough) c.clearRect(0, 0, w, h);
    else {
      c.fillStyle = "#020306";
      c.fillRect(0, 0, w, h);
      BEATS[id](f, k);
    }
    // Letterbox bars that open as the film ends.
    const bar = h * 0.11 * (1 - easeInOut(clamp01((k - 0.82) / 0.18)));
    c.fillStyle = "#000";
    c.fillRect(0, 0, w, bar);
    c.fillRect(0, h - bar, w, bar);
  }, undefined, seeThrough);

  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === "Enter" && ready) {
        e.preventDefault();
        onSkip();
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [ready, onSkip]);

  return (
    <div className="tc-film" data-trial={id} data-ready={ready || undefined} data-still={still || undefined} data-see-through={seeThrough || undefined}>
      <canvas ref={canvas} className="tc-canvas" aria-hidden="true" />
      <div className="tc-copy">
        <span className="tc-chapter">{chapter}</span>
        <h2 className="tc-title">{title}</h2>
        <span className="tc-rival">
          <b>{rival}</b> · {detail}
        </span>
        {taunt && <p className="tc-taunt">“{taunt}”</p>}
      </div>
      <p className="tc-controls">{controls}</p>
      <div className="tc-corner">
        {ready ? (
          <>
            <span className="tc-count" aria-live="assertive">{count}</span>
            <button ref={skip} className="tc-skip" onClick={onSkip}>
              Skip <kbd>Enter</kbd>
            </button>
          </>
        ) : (
          <span className="tc-loading" role="progressbar" aria-label="Preparing the trial" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
            <i style={{ width: `${Math.round(progress * 100)}%` }} />
            <small>Preparing the trial · {Math.round(progress * 100)}%</small>
          </span>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Shared beats
// ---------------------------------------------------------------------------

const seg = (k: number, a: number, b: number) => clamp01((k - a) / (b - a));

function plate(f: SceneFrame, id: TrialId, alpha: number, zoom = 1, fx = 0.5, fy = 0.5) {
  const img = imageFor(environmentUrl(id));
  if (!img || alpha <= 0) return;
  f.c.globalAlpha = alpha;
  drawCover(f.c, img, 0, 0, f.w, f.h, fx, fy, zoom);
  f.c.globalAlpha = 1;
}

/** Reveal the plate through a growing circle from (x, y), with a glowing rim. */
function irisReveal(f: SceneFrame, id: TrialId, x: number, y: number, r: number, zoom: number, rim = "#ffd98a") {
  const { c } = f;
  if (r <= 0) return;
  c.save();
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.clip();
  plate(f, id, 1, zoom);
  c.restore();
  c.globalCompositeOperation = "lighter";
  c.strokeStyle = rim;
  c.globalAlpha = 0.5;
  c.lineWidth = 6;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.stroke();
  c.globalAlpha = 1;
  c.globalCompositeOperation = "source-over";
}

function spriteAt(f: SceneFrame, id: SpriteId, x: number, y: number, height: number, o: { alpha?: number; rot?: number; ax?: number; ay?: number; flip?: boolean; filter?: string } = {}) {
  const img = sprite(id);
  if (!img || (o.alpha ?? 1) <= 0) return;
  const { c } = f;
  const w = (img.width / img.height) * height;
  c.save();
  c.globalAlpha = o.alpha ?? 1;
  c.translate(x, y);
  if (o.rot) c.rotate(o.rot);
  if (o.flip) c.scale(-1, 1);
  if (o.filter) c.filter = o.filter;
  c.drawImage(img, -w * (o.ax ?? 0.5), -height * (o.ay ?? 0.5), w, height);
  c.restore();
}

function vignette(f: SceneFrame, strength: number, color = "0,0,0") {
  const { c, w, h } = f;
  const g = c.createRadialGradient(w / 2, h / 2, h * 0.25, w / 2, h / 2, h * 0.95);
  g.addColorStop(0, `rgba(${color},0)`);
  g.addColorStop(1, `rgba(${color},${strength})`);
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
}

// ---------------------------------------------------------------------------
// The eight films
// ---------------------------------------------------------------------------

const BEATS: Record<TrialId, Beat> = {
  // Petals gather in darkness, a lotus blooms, and the camera descends into the garden.
  lotus(f, k) {
    const { c, w, h } = f;
    const cx = w / 2, cy = h * 0.52;
    const gather = easeOut(seg(k, 0, 0.42));
    for (let i = 0; i < 90; i++) {
      const a = hash(i) * Math.PI * 2 + k * 3 * (hash(i * 3) > 0.5 ? 1 : -1);
      const r = lerp(h * (0.5 + hash(i * 7) * 0.6), h * 0.05, gather);
      const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r * 0.7;
      glowDot(c, x, y, 6 + hash(i * 5) * 8, hash(i * 2) > 0.5 ? "#d58bff" : "#ff9bd8", (1 - seg(k, 0.4, 0.55)) * 0.8);
    }
    const bloom = easeOut(seg(k, 0.3, 0.62));
    glowDot(c, cx, cy, h * 0.45 * bloom, "#c27bff", 0.55 * bloom);
    // The bloom opens from its glowing throat, where the petals gathered.
    spriteAt(f, "lotus", cx, cy, h * lerp(0.05, 0.42, bloom), { alpha: bloom * (1 - seg(k, 0.78, 0.95)), ax: SPRITE_POINTS.lotus.throat.x, ay: SPRITE_POINTS.lotus.throat.y });
    const r = easeInOut(seg(k, 0.55, 0.97)) * Math.hypot(w, h);
    irisReveal(f, "lotus", cx, cy, r, lerp(1.45, 1.02, seg(k, 0.55, 1)), "#e2a8ff");
  },

  // Darkness and a heartbeat; the glow-worms on the giant wake; the braziers catch; into the run.
  cyclops(f, k) {
    const { c, w, h } = f;
    const beat = (t: number) => Math.pow(Math.max(0, Math.sin(t * Math.PI)), 12);
    const pulse = Math.max(beat(seg(k, 0.02, 0.14)), beat(seg(k, 0.16, 0.28)));
    const ignite = seg(k, 0.4, 0.75);
    plate(f, "cyclops", 0.15 + ignite * 0.55 + seg(k, 0.8, 1) * 0.3, lerp(1.25, 1.05, seg(k, 0.3, 1)), 0.55, 0.45);
    // Gorrath, eyeless, lit only by the glow-worms waking along his shoulders.
    const wake = easeOut(seg(k, 0.26, 0.5)), fade = 1 - seg(k, 0.82, 1);
    const gh = h * 0.95, gw = gh * (SPRITES.cyclops.w / SPRITES.cyclops.h), gx = w * 0.55, gy = h * 0.62;
    spriteAt(f, "cyclops", gx, gy, gh, { alpha: wake * 0.85 * fade, filter: `brightness(${0.35 + wake * 0.35})` });
    c.globalCompositeOperation = "lighter";
    SPRITE_POINTS.cyclops.glow.forEach((p, i) => {
      const on = easeOut(seg(k, 0.26 + i * 0.03, 0.4 + i * 0.03)) * fade;
      const x = gx + (p.x - 0.5) * gw, y = gy + (p.y - 0.5) * gh;
      glowDot(c, x, y, 18 + on * 46, "#3fe0a0", on * 0.8);
      glowDot(c, x, y, 5 + on * 9, "#d8fff0", on);
    });
    c.globalCompositeOperation = "source-over";
    // Torches ignite outward from the centre.
    for (let i = 0; i < 6; i++) {
      const side = i % 2 ? 1 : -1, row = Math.floor(i / 2);
      const on = easeOut(seg(k, 0.42 + row * 0.08, 0.52 + row * 0.08));
      const x = w / 2 + side * w * (0.18 + row * 0.13), y = h * (0.58 + row * 0.1), bh = h * (0.22 + row * 0.07);
      spriteAt(f, "brazier", x, y, bh, { alpha: Math.max(0.15, on), ay: 1, filter: `brightness(${0.4 + on * 0.8})` });
      if (on > 0) {
        // The flame burns inside the lantern's glass, a third of the way down.
        const fy = y - bh * (1 - SPRITE_POINTS.brazier.flame.y);
        c.globalCompositeOperation = "lighter";
        glowDot(c, x, fy, (90 + row * 35) * on, "#ffa040", on * (0.85 + Math.sin(k * 90 + i) * 0.1));
        glowDot(c, x, fy, (26 + row * 8) * on, "#fff0c0", on);
        c.globalCompositeOperation = "source-over";
      }
    }
    vignette(f, 0.9 - ignite * 0.4);
    if (pulse > 0) vignette(f, pulse * 0.7, "150,10,0");
  },

  // Wind gathers into a compass; the clouds part; down to the ship.
  aeolus(f, k) {
    const { c, w, h } = f;
    const cx = w / 2, cy = h / 2;
    plate(f, "aeolus", seg(k, 0.5, 0.8), lerp(1.4, 1.02, easeInOut(seg(k, 0.5, 1))), 0.5, 0.55);
    const form = easeOut(seg(k, 0, 0.45));
    c.lineCap = "round";
    for (let i = 0; i < 60; i++) {
      const a0 = hash(i) * Math.PI * 2;
      const a = a0 + (1 - form) * 4 + k * 2;
      const r = lerp(h * (0.6 + hash(i * 3) * 0.4), h * 0.26, form);
      c.strokeStyle = `rgba(170,230,255,${0.5 * (1 - seg(k, 0.55, 0.7))})`;
      c.lineWidth = 2;
      c.beginPath();
      c.arc(cx, cy, r, a, a + 0.25 + hash(i * 9) * 0.3);
      c.stroke();
    }
    const compass = easeOut(seg(k, 0.25, 0.5)) * (1 - seg(k, 0.6, 0.75));
    // The Wayglass turns about its needle's pivot, not the middle of the picture (its ring sits on top).
    spriteAt(f, "wind-compass", cx, cy, h * 0.5, { alpha: compass, rot: (1 - form) * 2, ax: SPRITE_POINTS["wind-compass"].pivot.x, ay: SPRITE_POINTS["wind-compass"].pivot.y });
    // Two banks of cloud parting.
    const part = easeInOut(seg(k, 0.5, 0.9));
    for (const side of [-1, 1]) {
      for (let i = 0; i < 9; i++) {
        const x = cx + side * (w * 0.1 + part * w * 0.7 + hash(i * 4 + side) * w * 0.25);
        const y = h * (0.1 + hash(i * 6 + side) * 0.8);
        const r = h * (0.25 + hash(i * 8) * 0.2);
        const g = c.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, "rgba(210,220,235,0.92)");
        g.addColorStop(1, "rgba(210,220,235,0)");
        c.globalAlpha = seg(k, 0.35, 0.5) * (1 - seg(k, 0.85, 1));
        c.fillStyle = g;
        c.fillRect(x - r, y - r, r * 2, r * 2);
      }
    }
    c.globalAlpha = 1;
  },

  // Ingredients orbit the cauldron; violet smoke rises and opens on the chamber.
  circe(f, k) {
    const { c, w, h } = f;
    const cx = w / 2, cy = h * 0.6;
    plate(f, "circe", seg(k, 0.62, 0.95), lerp(1.2, 1.02, seg(k, 0.6, 1)));
    const stay = 1 - seg(k, 0.7, 0.92);
    glowDot(c, cx, cy - h * 0.1, h * 0.5, "#9b4dff", 0.35 * stay);
    const orbit = ["potion", "lotus", "potion", "lotus"] as const;
    orbit.forEach((id, i) => {
      const a = k * 7 + (i / orbit.length) * Math.PI * 2;
      const r = h * 0.3 * (1 - seg(k, 0.5, 0.7) * 0.6);
      const x = cx + Math.cos(a) * r * 1.4, y = cy - h * 0.16 + Math.sin(a) * r * 0.45;
      spriteAt(f, id, x, y, h * 0.14, { alpha: seg(k, 0, 0.2) * stay, rot: Math.sin(a) * 0.3 });
    });
    spriteAt(f, "cauldron", cx, cy + h * 0.12, h * 0.42, { alpha: seg(k, 0, 0.15) * stay, ay: 1 });
    // Smoke columns.
    for (let i = 0; i < 26; i++) {
      const u = (k * 1.3 + hash(i)) % 1;
      const x = cx + Math.sin(u * 6 + i) * h * 0.12 * u + (hash(i * 2) - 0.5) * 40;
      const y = cy - h * 0.12 - u * h * 0.7;
      const r = 40 + u * 160;
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(150,70,220,${0.35 * (1 - u) * (1 - seg(k, 0.85, 1))})`);
      g.addColorStop(1, "rgba(150,70,220,0)");
      c.fillStyle = g;
      c.fillRect(x - r, y - r, r * 2, r * 2);
    }
    vignette(f, 0.7);
  },

  // Musical threads rise from the sea; a golden lyre forms; its strings wake one by one.
  sirens(f, k) {
    const { c, w, h } = f;
    plate(f, "sirens", 0.35 + seg(k, 0.75, 1) * 0.65, lerp(1.15, 1.08, k), 0.55, 0.46);
    c.fillStyle = `rgba(2,6,18,${0.55 * (1 - seg(k, 0.75, 1))})`;
    c.fillRect(0, 0, w, h);
    const colors = ["#ff5b4f", "#4fb0ff", "#3fe08e", "#ffcf52"];
    const rise = easeOut(seg(k, 0, 0.4));
    colors.forEach((col, i) => {
      c.strokeStyle = col;
      c.globalAlpha = 0.6 * (1 - seg(k, 0.5, 0.7));
      c.lineWidth = 3;
      c.beginPath();
      for (let x = 0; x <= w; x += 12) {
        const y = h * (1.05 - rise * (0.45 + i * 0.06)) + Math.sin(x / 90 + k * 12 + i) * 24;
        if (x) c.lineTo(x, y);
        else c.moveTo(x, y);
      }
      c.stroke();
    });
    c.globalAlpha = 1;
    const form = easeOut(seg(k, 0.3, 0.6));
    const lyreH = h * 0.66, lyreW = lyreH * (SPRITES.lyre.w / SPRITES.lyre.h);
    const top = h * 0.17, left = w / 2 - lyreW / 2;
    glowDot(c, w / 2, h * 0.52, h * 0.5 * form, "#ffc35a", 0.3 * form);
    spriteAt(f, "lyre", w / 2, top, lyreH, { alpha: form * (1 - seg(k, 0.88, 1)), ay: 0 });
    // The Wayharp's four strings light one by one, each down its own painted line, yoke to pin.
    const harp = SPRITE_POINTS.lyre;
    harp.strings.forEach((p, i) => {
      const on = easeOut(seg(k, 0.55 + i * 0.07, 0.62 + i * 0.07)) * (1 - seg(k, 0.88, 1));
      if (on <= 0) return;
      const x1 = left + p * lyreW, y1 = top + harp.top * lyreH;
      const x2 = x1, y2 = top + harp.bottom * lyreH;
      c.globalCompositeOperation = "lighter";
      for (const [lw, a] of [[22, 0.15], [8, 0.4], [3, 1]] as const) {
        c.strokeStyle = colors[i];
        c.globalAlpha = a * on;
        c.lineWidth = lw;
        c.beginPath();
        c.moveTo(x1, y1);
        c.lineTo(x2, y2);
        c.stroke();
      }
      c.globalAlpha = 1;
      c.globalCompositeOperation = "source-over";
    });
  },

  // Lightning shows six silhouettes; the sea turns into a whirlpool and pulls us in.
  scylla(f, k) {
    const { c, w, h } = f;
    plate(f, "scylla", seg(k, 0.82, 1), lerp(1.3, 1.02, seg(k, 0.6, 1)), 0.45, 0.5);
    const flashes = [0.08, 0.22, 0.34];
    let flash = 0;
    for (const at of flashes) flash = Math.max(flash, Math.max(0, 1 - Math.abs(k - at) / 0.035));
    // Silhouettes, seen only by the lightning: each head hangs from its cut tendril, which runs off the frame.
    const head = SPRITE_POINTS["scylla-head"];
    for (let i = 0; i < 6; i++) {
      const x = w * (0.62 + (i % 3) * 0.1 + (i > 2 ? 0.05 : 0)), y = h * (0.25 + Math.floor(i / 3) * 0.28 + (i % 3) * 0.04);
      const lit = 0.12 + flash * 0.5;
      const alpha = (0.35 + flash * 0.65) * (1 - seg(k, 0.5, 0.65));
      const size = h * 0.3, width = size * (SPRITES["scylla-head"].w / SPRITES["scylla-head"].h);
      // The tendril first, from the cut plane up and away, so the cut never shows.
      if (alpha > 0) {
        c.save();
        c.globalAlpha = alpha;
        c.strokeStyle = `rgba(${Math.round(30 + flash * 70)},${Math.round(14 + flash * 30)},${Math.round(34 + flash * 60)},1)`;
        c.lineCap = "round";
        c.lineWidth = size * 0.2;
        c.beginPath();
        c.moveTo(x - size * 0.02, y);
        c.bezierCurveTo(x + size * 0.35, y - size * 0.1, x + size * 0.2, y - size * 0.9, x + size * 0.7, -size * 0.2);
        c.stroke();
        c.restore();
      }
      spriteAt(f, "scylla-head", x, y, size, { alpha, ax: head.cut.x, ay: head.cut.y, filter: `brightness(${lit}) saturate(0.4) hue-rotate(-20deg)` });
      if (flash > 0.3) glowDot(f.c, x + (head.lure.x - head.cut.x) * width, y + (head.lure.y - head.cut.y) * size, 12, "#d48bff", flash);
    }
    if (flash > 0) {
      const x = w * (0.2 + hash(Math.round(k * 30)) * 0.4);
      strokeBolt(c, boltPath(x, -10, x + 80, h * 0.6, 160, Math.round(k * 30)), flash, 3);
      c.fillStyle = `rgba(200,220,255,${flash * 0.25})`;
      c.fillRect(0, 0, w, h);
    }
    // The whirlpool opens and spins up to fill the frame.
    const spin = easeInOut(seg(k, 0.45, 0.95));
    if (spin > 0) {
      c.save();
      c.translate(w / 2, h * 0.55);
      c.rotate(-k * 9);
      c.globalAlpha = spin * (1 - seg(k, 0.9, 1));
      const size = lerp(h * 0.1, Math.hypot(w, h) * 0.9, spin);
      const img = sprite("whirlpool");
      if (img) c.drawImage(img, -size / 2, -size / 2, size, size);
      c.restore();
    }
    vignette(f, 0.85);
  },

  // Broken timbers gather into a raft; a great wave crosses the screen.
  calypso(f, k) {
    const { c, w, h } = f;
    const wave = easeInOut(seg(k, 0.55, 0.9));
    const front = lerp(-w * 0.3, w * 1.3, wave);
    // Behind the wave, the sea is already there.
    c.save();
    c.beginPath();
    c.rect(0, 0, Math.max(0, front), h);
    c.clip();
    plate(f, "calypso", 1, lerp(1.15, 1.02, seg(k, 0.55, 1)));
    c.restore();
    const gather = easeOut(seg(k, 0, 0.45));
    for (let i = 0; i < 6; i++) {
      const sx = w * (hash(i * 3) < 0.5 ? -0.1 : 1.1), sy = h * (0.1 + hash(i * 5) * 0.8);
      const tx = w / 2 + (i - 2.5) * 30, ty = h * 0.55;
      spriteAt(f, "driftwood", lerp(sx, tx, gather), lerp(sy, ty, gather), h * 0.16, { alpha: 1 - seg(k, 0.4, 0.5), rot: (1 - gather) * (hash(i) * 6 - 3) });
    }
    spriteAt(f, "raft", w / 2, h * 0.56, h * 0.4, { alpha: easeOut(seg(k, 0.38, 0.52)) * (front < w * 0.4 ? 1 : 0) });
    // The wave's face.
    if (wave > 0 && wave < 1) {
      const g = c.createLinearGradient(front - 260, 0, front + 40, 0);
      g.addColorStop(0, "rgba(20,90,110,0)");
      g.addColorStop(0.6, "rgba(40,140,160,0.9)");
      g.addColorStop(0.92, "rgba(230,250,255,0.95)");
      g.addColorStop(1, "rgba(230,250,255,0)");
      c.fillStyle = g;
      c.fillRect(front - 260, 0, 300, h);
      for (let i = 0; i < 40; i++) glowDot(c, front + (hash(i) - 0.5) * 60, hash(i * 7) * h, 10 + hash(i * 3) * 20, "#eafcff", 0.6);
    }
    vignette(f, 0.6);
  },

  // The axe rings light one by one; an arrow threads them; Ithaca at sunrise.
  bow(f, k) {
    const { c, w, h } = f;
    plate(f, "bow", 0.2 + seg(k, 0.66, 0.9) * 0.8, lerp(1.25, 1.03, seg(k, 0.6, 1)), 0.6, 0.5);
    c.fillStyle = `rgba(4,3,2,${0.7 * (1 - seg(k, 0.66, 0.9))})`;
    c.fillRect(0, 0, w, h);
    const n = 6;
    for (let i = 0; i < n; i++) {
      const d = i / (n - 1);
      const x = lerp(w * 0.22, w * 0.72, Math.pow(d, 0.8)), y = lerp(h * 0.62, h * 0.48, d);
      const size = lerp(h * 0.34, h * 0.12, d);
      const lit = easeOut(seg(k, 0.08 + i * 0.07, 0.16 + i * 0.07));
      // Anchored on the ring's opening, so the arrow's path threads every ring.
      const ring = SPRITE_POINTS["axe-target"];
      spriteAt(f, "axe-target", x, y, size, { alpha: (0.25 + lit * 0.75) * (1 - seg(k, 0.82, 1)), ax: ring.opening.x, ay: ring.opening.y });
      if (lit > 0) glowDot(c, x, y, size * ring.radius * (SPRITES["axe-target"].w / SPRITES["axe-target"].h) * 1.6, "#ffcf6a", lit * 0.5 * (1 - seg(k, 0.82, 1)));
    }
    const fly = seg(k, 0.5, 0.68);
    if (fly > 0 && fly < 1) {
      const x = lerp(-w * 0.05, w * 0.85, easeInOut(fly)), y = lerp(h * 0.64, h * 0.47, easeInOut(fly));
      c.strokeStyle = "rgba(255,230,170,0.85)";
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(x - 180, y + 34);
      c.lineTo(x, y);
      c.stroke();
      glowDot(c, x, y, 30, "#fff1c4", 1);
    }
    const dawn = seg(k, 0.66, 0.8) * (1 - seg(k, 0.8, 1));
    if (dawn > 0) {
      c.fillStyle = `rgba(255,220,150,${dawn * 0.45})`;
      c.fillRect(0, 0, w, h);
    }
    vignette(f, 0.6);
  },
};
