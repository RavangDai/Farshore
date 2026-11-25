"use client";
import { useEffect, useRef, type MutableRefObject } from "react";

/**
 * The temple's living air, as two small canvases pinned to the painting: the
 * brazier's fire, and the particles (dust in the moonlight, embers, and, while
 * a question is being answered, gold drawn from the player's words towards
 * Pythia). Both read `heat` each frame rather than re-rendering with React, and
 * both stop while the page is hidden.
 */

export type Heat = { ritual: number; voice: number };
type Sprite = HTMLCanvasElement;
const rand = (a: number, b: number) => a + Math.random() * (b - a);

const cache = new Map<string, Sprite>();
function glow(r: number, g: number, b: number): Sprite {
  const key = `${r},${g},${b}`;
  let s = cache.get(key);
  if (!s) {
    s = document.createElement("canvas");
    s.width = s.height = 64;
    const c = s.getContext("2d")!, grad = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, `rgba(${key},1)`); grad.addColorStop(0.35, `rgba(${key},0.42)`); grad.addColorStop(1, `rgba(${key},0)`);
    c.fillStyle = grad; c.fillRect(0, 0, 64, 64);
    cache.set(key, s);
  }
  return s;
}

/** Runs a frame loop that sleeps with the tab, and keeps the canvas at its layout size. */
function useCanvas(draw: (c: CanvasRenderingContext2D, w: number, h: number, dt: number, t: number) => void, dpr: number, on: boolean) {
  const ref = useRef<HTMLCanvasElement>(null), latest = useRef(draw);
  latest.current = draw;
  useEffect(() => {
    const canvas = ref.current, c = canvas?.getContext("2d");
    if (!canvas || !c || !on) return;
    const ratio = Math.min(window.devicePixelRatio || 1, dpr);
    let w = 0, h = 0, raf = 0, last = 0, t = 0;
    const fit = () => { w = canvas.offsetWidth; h = canvas.offsetHeight; canvas.width = Math.max(1, Math.round(w * ratio)); canvas.height = Math.max(1, Math.round(h * ratio)); };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(canvas);
    const frame = (now: number) => {
      raf = 0;
      if (document.hidden) return;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
      last = now; t += dt;
      c.setTransform(ratio, 0, 0, ratio, 0, 0);
      c.clearRect(0, 0, w, h);
      latest.current(c, w, h, dt, t);
      raf = requestAnimationFrame(frame);
    };
    const start = () => { if (!raf && !document.hidden) { last = 0; raf = requestAnimationFrame(frame); } };
    start();
    document.addEventListener("visibilitychange", start);
    return () => { cancelAnimationFrame(raf); watch.disconnect(); document.removeEventListener("visibilitychange", start); };
  }, [dpr, on]);
  return ref;
}

type Tongue = { x: number; age: number; life: number; size: number; sway: number };
/** The brazier beside her, drawn over the painted flame so it truly burns. */
export function BrazierFire({ heat, dpr, on }: { heat: MutableRefObject<Heat>; dpr: number; on: boolean }) {
  const tongues = useRef<Tongue[]>([]), sparks = useRef<{ x: number; y: number; vx: number; vy: number; age: number; life: number }[]>([]);
  const ref = useCanvas((c, w, h, dt, t) => {
    const k = heat.current.ritual, list = tongues.current, hot = 22 + Math.round(k * 10);
    while (list.length < hot) list.push({ x: rand(-1, 1), age: rand(0, 1), life: rand(0.5, 1.05), size: rand(0.6, 1.2), sway: rand(0, 10) });
    c.globalCompositeOperation = "lighter";
    const base = h * 0.82, cx = w * 0.5, reach = h * (0.34 + k * 0.12);
    for (const f of list) {
      f.age += dt;
      if (f.age > f.life) { if (list.length > hot) { list.splice(list.indexOf(f), 1); continue; } f.age = 0; f.life = rand(0.5, 1.05); f.x = rand(-1, 1); f.size = rand(0.6, 1.2); }
      const u = f.age / f.life, r = w * 0.085 * f.size * (1 - u * 0.72);
      const x = cx + f.x * w * 0.1 * (1 - u * 0.75) + Math.sin(t * 5 + f.sway + u * 4) * w * 0.018, y = base - u * reach * f.size;
      c.globalAlpha = Math.sin(Math.PI * Math.min(1, u * 1.25 + 0.08)) * 0.34;
      c.drawImage(u < 0.3 ? glow(255, 224, 150) : u < 0.62 ? glow(255, 150, 54) : glow(214, 70, 22), x - r, y - r * 1.5, r * 2, r * 3);
    }
    const s = sparks.current;
    if (Math.random() < dt * (2.4 + k * 9)) s.push({ x: cx + rand(-0.07, 0.07) * w, y: base - h * 0.1, vx: rand(-9, 14), vy: rand(-46, -24) * (h / 160), age: 0, life: rand(0.9, 2.1) });
    for (let i = s.length - 1; i >= 0; i--) {
      const p = s[i];
      p.age += dt; p.x += (p.vx + Math.sin(t * 6 + i) * 10) * dt; p.y += p.vy * dt;
      if (p.age > p.life) { s.splice(i, 1); continue; }
      c.globalAlpha = (1 - p.age / p.life) * 0.9;
      c.drawImage(glow(255, 170, 80), p.x - 2.2, p.y - 2.2, 4.4, 4.4);
    }
    c.globalAlpha = 1;
  }, dpr, on);
  return <canvas ref={ref} className="dl-brazier" aria-hidden="true" />;
}

type Mote = { x: number; y: number; vx: number; vy: number; phase: number; size: number; warm: boolean };
type Offering = { x: number; y: number; fx: number; fy: number; bend: number; u: number; speed: number; size: number; phase: number };
/** Where the gold gathers: her open hands and breast, in % of the painting. */
const PYTHIA = { x: 23.5, y: 44 };

/** Dust, embers, and the offering of gold. `origin` is where the player's words rise from, in % of the painting. */
export function TempleParticles({ heat, origin, density, dpr, on }: { heat: MutableRefObject<Heat>; origin: MutableRefObject<{ x: number; y: number }>; density: number; dpr: number; on: boolean }) {
  const motes = useRef<Mote[]>([]), gold = useRef<Offering[]>([]);
  const ref = useCanvas((c, w, h, dt, t) => {
    const want = Math.round(64 * density), list = motes.current, k = heat.current.ritual;
    while (list.length < want) list.push({ x: rand(0, 78), y: rand(0, 100), vx: rand(-0.35, 0.5), vy: rand(-0.7, 0.1), phase: rand(0, 20), size: rand(0.7, 1.9), warm: Math.random() < 0.55 });
    c.globalCompositeOperation = "lighter";
    for (const m of list) {
      m.x += (m.vx + Math.sin(t * 0.4 + m.phase) * 0.25) * dt; m.y += m.vy * dt;
      if (m.y < -3 || m.x < -3 || m.x > 82) { m.x = rand(4, 76); m.y = 102; }
      const r = m.size * (w / 1672) * 2.1;
      c.globalAlpha = (0.16 + 0.3 * (0.5 + 0.5 * Math.sin(t * 1.3 + m.phase))) * (1 + k * 0.5);
      c.drawImage(m.warm ? glow(255, 206, 134) : glow(190, 212, 248), (m.x / 100) * w - r, (m.y / 100) * h - r, r * 2, r * 2);
    }
    const g = gold.current;
    const cap = Math.round(120 * density);
    if (k > 0.12 && g.length < cap) for (let n = 0; n < dt * 46 * density * k; n++) if (Math.random() < 0.9) g.push({ x: 0, y: 0, fx: origin.current.x + rand(-7, 7), fy: origin.current.y + rand(-5, 5), bend: rand(-15, 11), u: 0, speed: rand(0.22, 0.42), size: rand(0.8, 2), phase: rand(0, 9) });
    for (let i = g.length - 1; i >= 0; i--) {
      const p = g[i];
      p.u += dt * p.speed * (0.45 + p.u * 1.1);
      if (p.u >= 1) { g.splice(i, 1); continue; }
      // A long, bowed drift that gathers speed as it nears her.
      const u = p.u, ease = u * u * (3 - 2 * u);
      p.x = p.fx + (PYTHIA.x - p.fx) * ease;
      p.y = p.fy + (PYTHIA.y - p.fy) * ease + Math.sin(Math.PI * u) * p.bend + Math.sin(t * 2 + p.phase) * 0.6;
      const r = p.size * (w / 1672) * 3, a = Math.min(1, u * 5) * (1 - Math.max(0, u - 0.82) / 0.18);
      c.globalAlpha = a * 0.85;
      c.drawImage(glow(255, 206, 110), (p.x / 100) * w - r, (p.y / 100) * h - r, r * 2, r * 2);
      c.globalAlpha = a * 0.5;
      c.drawImage(glow(255, 240, 206), (p.x / 100) * w - r * 0.4, (p.y / 100) * h - r * 0.4, r * 0.8, r * 0.8);
    }
    c.globalAlpha = 1;
  }, dpr, on);
  return <canvas ref={ref} className="dl-particles" aria-hidden="true" />;
}
