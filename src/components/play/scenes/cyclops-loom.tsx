"use client";
import { useRef } from "react";
import { START_GAP, type CaveState } from "../../../lib/encounters/cave-runner";
import { SPRITE_POINTS } from "../../../lib/assets/manifest";
import { sprite, useTrialAssets } from "../../../lib/assets/preload";
import { Particles, clamp01, glowDot, lerp, useSceneLoop, type SceneFrame, type SceneQuality } from "../../../lib/render/scene-kit";

/**
 * Gorrath, felt from behind. The 3D cave looks ahead down the causeway,
 * so the giant at your back is shown the way a chase film would: a rear view
 * inset that fills with him as the gap closes and shows the boulder he raises,
 * his hand reaching in at the frame's edge when he is nearly on you, a
 * heartbeat at the edges of the screen, and embers rising off the lava.
 * He has no eyes: the glow-worms along his shoulders are his light, and they
 * flare as he winds up a throw.
 *
 * Read-only: everything is drawn from the engine's `cyclops` state.
 */
const GIANT = SPRITE_POINTS.cyclops;

export function CyclopsLoom({ state, paused, still, effects, quality }: { state: CaveState; paused: boolean; still: boolean; effects: number; quality: SceneQuality }) {
  useTrialAssets("cyclops");
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef(state);
  latest.current = state;
  const fx = useRef({ particles: new Particles(160), roar: 0, lastRoar: 0 });
  useSceneLoop(canvas, { paused, still, effects, quality }, frame => drawLoom(frame, latest.current, fx.current), undefined, true);
  return <canvas ref={canvas} className="sc-loom" aria-hidden="true" />;
}

function drawLoom(f: SceneFrame, s: CaveState, fx: { particles: Particles; roar: number; lastRoar: number }) {
  const { c, w, h, t, dt } = f;
  c.clearRect(0, 0, w, h);
  const cy = s.cyclops;
  const near = clamp01(1 - (cy.gap - 8) / (START_GAP - 8));
  const winding = cy.state === "winding";
  const throwing = cy.state === "throwing";
  if (cy.roarAt !== fx.lastRoar) {
    fx.lastRoar = cy.roarAt;
    fx.roar = 1;
  }
  fx.roar = Math.max(0, fx.roar - dt * 1.4);

  // Embers off the lava, drifting up through the frame.
  if (f.fx > 0 && !f.still && s.zone !== "daylight") {
    fx.particles.burst(dt * 60 * 0.5, f.fx, () => ({
      kind: "ember",
      x: Math.random() * w,
      y: h + 10,
      vx: (Math.random() - 0.5) * 40,
      vy: -60 - Math.random() * 90,
      life: 3 + Math.random() * 3,
      size: 2 + Math.random() * 3.5,
      color: Math.random() < 0.3 ? "#ffd07a" : "#ff7a2a",
      drag: 0.05,
    }));
  }
  fx.particles.update(dt);
  fx.particles.draw(c);

  const giant = sprite("cyclops");
  const boulder = sprite("boulder");

  // --- The reaching hand, when he is nearly on you --------------------------
  const reach = clamp01((near - 0.62) / 0.38) + (throwing ? 0.25 : 0);
  if (giant && reach > 0.01) {
    const handW = giant.width * GIANT.reach.w, handH = giant.height * GIANT.reach.h;
    const size = h * lerp(0.5, 0.95, reach);
    const sway = f.still ? 0 : Math.sin(t / 260) * 0.04 * reach;
    c.save();
    c.globalAlpha = clamp01(reach * 1.3) * 0.92;
    // From the bottom-left corner, the claw tipped so its fingers reach toward the middle of the screen.
    c.translate(lerp(-size * 0.5, size * 0.28, reach), h + lerp(size * 0.35, -size * 0.04, reach));
    c.rotate(0.3 + sway);
    c.filter = `blur(${lerp(6, 1.5, reach)}px) brightness(${lerp(0.5, 0.85, reach)})`;
    c.drawImage(giant, giant.width * GIANT.reach.x, giant.height * GIANT.reach.y, handW, handH, -size * 0.5, -size * 0.55, size * (handW / handH), size);
    c.filter = "none";
    c.restore();
  }

  // --- Heartbeat at the edges as the gap closes ------------------------------
  const pulse = f.still ? 0.5 : 0.5 + 0.5 * Math.pow(Math.max(0, Math.sin(t / (lerp(520, 300, near)) * Math.PI)), 6);
  const danger = Math.max(near * near * (0.35 + pulse * 0.4), fx.roar * 0.45, winding ? 0.18 : 0);
  if (danger > 0.02) {
    const g = c.createRadialGradient(w / 2, h * 0.55, h * 0.35, w / 2, h * 0.55, h * 1.05);
    g.addColorStop(0, "rgba(140,10,0,0)");
    g.addColorStop(1, `rgba(140,10,0,${Math.min(0.6, danger)})`);
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  }

  // --- Rear view: the giant behind you ----------------------------------------
  if (s.zone === "daylight" && near < 0.2) return;
  const box = { x: w * 0.022, y: h * 0.17, w: Math.min(330, w * 0.21), h: Math.min(186, w * 0.118) };
  c.save();
  c.beginPath();
  c.roundRect(box.x, box.y, box.w, box.h, 10);
  c.clip();
  // Tunnel behind: torchlit rock fading to black.
  const tunnel = c.createRadialGradient(box.x + box.w / 2, box.y + box.h * 0.45, 4, box.x + box.w / 2, box.y + box.h * 0.45, box.w * 0.7);
  tunnel.addColorStop(0, s.zone === "daylight" ? "#d8c8a0" : "#5a2c14");
  tunnel.addColorStop(0.5, s.zone === "daylight" ? "#6a5a40" : "#24110a");
  tunnel.addColorStop(1, "#070403");
  c.fillStyle = tunnel;
  c.fillRect(box.x, box.y, box.w, box.h);
  // Floor lines receding.
  c.strokeStyle = "rgba(255,170,90,0.18)";
  c.lineWidth = 1;
  for (const k of [-1, -0.33, 0.33, 1]) {
    c.beginPath();
    c.moveTo(box.x + box.w / 2 + k * 14, box.y + box.h * 0.5);
    c.lineTo(box.x + box.w / 2 + k * box.w * 0.6, box.y + box.h);
    c.stroke();
  }
  if (giant) {
    const stomp = f.still ? 0 : Math.abs(Math.sin((cy.stride / 1000) * Math.PI * 2)) * 6;
    const gh = box.h * lerp(0.55, 1.45, near);
    const gx = box.x + box.w * 0.5;
    const gy = box.y + box.h * lerp(0.86, 1.12, near) + stomp;
    c.save();
    c.translate(gx, gy);
    const gw = (giant.width / giant.height) * gh;
    c.drawImage(giant, -gw / 2, -gh, gw, gh);
    // The glow-worms along his shoulders, flaring as he winds up a throw.
    c.globalCompositeOperation = "lighter";
    for (const [i, p] of GIANT.glow.entries()) {
      const flicker = f.still ? 1 : 0.85 + 0.15 * Math.sin(t / 330 + i * 1.7);
      glowDot(c, -gw / 2 + p.x * gw, -gh + p.y * gh, (4 + gh * 0.035) * (winding ? 1.6 : 1), "#5cf2b0", Math.min(1, (0.55 + (winding ? 0.35 : 0) + fx.roar * 0.3) * flicker));
    }
    c.globalCompositeOperation = "source-over";
    if ((winding || throwing) && boulder) {
      const wind = winding ? 1 - cy.timer / Math.max(1, cy.windTotal) : 1;
      const bs = gh * 0.34, bw = bs * (boulder.width / boulder.height);
      // In his raised palm, lifted higher as the throw winds up. Close in, his hand is above the
      // inset's top edge: the wind-up keeps the boulder just inside it, so the throw is still told.
      const bx = -gw / 2 + GIANT.hand.x * gw;
      let by = -gh + GIANT.hand.y * gh - bs * lerp(0.05, 0.4, wind);
      if (winding) by = Math.max(by, box.y - gy + bs * 0.45);
      if (throwing) by -= 30;
      c.drawImage(boulder, bx - bw / 2, by - bs / 2, bw, bs);
      c.globalCompositeOperation = "lighter";
      glowDot(c, bx, by, bs * 0.7, "#ff6a1e", 0.45);
      c.globalCompositeOperation = "source-over";
    }
    c.restore();
  }
  // Dust kicked up by his stride.
  c.fillStyle = "rgba(200,150,110,0.12)";
  c.fillRect(box.x, box.y + box.h * 0.82, box.w, box.h * 0.18);
  c.restore();
  // Bronze frame and label.
  c.save();
  c.strokeStyle = winding ? `rgba(255,${120 + pulse * 80},60,0.95)` : "rgba(217,178,106,0.75)";
  c.lineWidth = winding ? 3 : 2;
  c.beginPath();
  c.roundRect(box.x, box.y, box.w, box.h, 10);
  c.stroke();
  c.font = `600 ${Math.round(box.h * 0.085)}px "Cinzel Variable", "Cinzel", serif`;
  c.textBaseline = "top";
  c.fillStyle = "#ffe6ad";
  c.shadowColor = "#000";
  c.shadowBlur = 6;
  c.fillText(winding ? "He raises a boulder" : "Gorrath", box.x + 10, box.y + 8);
  c.textAlign = "right";
  c.fillText(`${Math.round(cy.gap)} m`, box.x + box.w - 10, box.y + 8);
  c.restore();
}
