"use client";
import { useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { BEDS, CELL, COLS, CREW_SPOTS, DOOR, FERNS, FIGURES_OF_GLASS, PLAN, ROWS, RULES, cellX, cellZ, dreadOf, errandOf, promptOf, route, type GlasshouseAction, type GlasshouseState } from "../../../lib/encounters/glasshouse";
import { useSceneLoop, type SceneQuality } from "../../../lib/render/scene-kit";
import type { GlasshouseWorld } from "../../../lib/render/glasshouse-world";
import { ITEMS } from "../../../lib/lore/names";
import type { InputManager } from "../../../systems/input/manager";
import { pointerBinding, useControlLabels } from "../../../systems/input/use-input";

/**
 * The Glass Conservatory: sneaking through Vessaline's glasshouse at Kael's
 * shoulder (`glasshouse-world.ts`), or over a plan of it where WebGL is
 * unavailable.
 *
 * The rules (`GlasshouseState`) own every step, every sound and every scare.
 * This component draws them, tells the round which way the camera faces (so
 * "forward" is always into the picture), and keeps the few things a player
 * must be able to read at a glance: what she knows, where to go, what the
 * button will do, and when lightning is coming.
 */

/** Shared with the round: the camera's heading, and the touch stick (screen axes, y down). */
export type GlassView = { yaw: number; touch: { x: number; y: number } | null };

type Props = {
  state: GlasshouseState;
  active: boolean;
  paused: boolean;
  still: boolean;
  effects: number;
  quality: SceneQuality;
  shake: number;
  act: (a: GlasshouseAction) => void;
  input: InputManager;
  view: RefObject<GlassView>;
  onReady?: () => void;
  introClock?: () => number;
  onFootstep?: (surface: "stone", intensity: number, pan: number) => void;
};

const MOOD = { rounds: "calm", listen: "wary", look: "wary", search: "wary", lean: "wary", hunt: "hunt" } as const;
const WORDS = { rounds: "She suspects nothing", listen: "She’s coming to look", look: "She’s looking around", search: "She’s searching for you", lean: "She’s looking in the ferns", hunt: "She’s hunting you" } as const;
const PROMPT = { take: `Take the ${ITEMS.ward}`, free: "Break the glass", hide: "Hide in the fern", out: "Climb out" } as const;
const ERRAND = { sprig: "Wakeroot", crew: "Crewmate", door: "Way out" } as const;

export function GlasshouseScene(props: Props) {
  const { state: s, active, paused, still, quality, input, view } = props;
  const host = useRef<HTMLDivElement>(null), frameRef = useRef<HTMLDivElement>(null), marker = useRef<HTMLDivElement>(null), herMark = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<"3d" | "2d">("3d");
  const latest = useRef(props);
  latest.current = props;
  const drag = useRef<{ id: number; x: number; y: number; yaw: number; pitch: number } | null>(null);

  useEffect(() => {
    if (mode !== "3d") return;
    const node = host.current;
    if (!node) return;
    let world: GlasshouseWorld | null = null, disposed = false, handle = 0, previous = 0, clock = 0, announced = false;
    import("../../../lib/render/glasshouse-world")
      .then(({ GlasshouseWorld }) => {
        if (disposed) return;
        try {
          world = new GlasshouseWorld(node, quality);
        } catch (error) {
          console.warn("The glasshouse could not be drawn in 3D.", error);
          setMode("2d");
        }
      })
      .catch(() => !disposed && setMode("2d"));
    const frame = (now: number) => {
      const o = latest.current, dt = previous ? Math.min(0.05, (now - previous) / 1000) : 0.016;
      previous = now;
      if (world?.broken) { setMode("2d"); return; }
      if (world?.ready && !o.paused) {
        clock += dt;
        if (!announced) world.warm();
        const d = drag.current, look = { yaw: d?.yaw ?? 0, pitch: d?.pitch ?? 0, held: !!d };
        if (d) d.yaw = d.pitch = 0;
        world.render(o.state, { dt, t: clock, still: o.still, fx: o.quality === "lite" ? 0.4 : Math.max(0, Math.min(1, o.effects)), intro: o.introClock ? Math.min(1, o.introClock() / 3000) : 1, shake: o.shake, look, onFootstep: o.onFootstep });
        o.view.current.yaw = world.yaw;
        place(world, o.state);
        if (!announced) { announced = true; node.dataset.shown = ""; o.onReady?.(); }
      }
      handle = requestAnimationFrame(frame);
    };
    handle = requestAnimationFrame(frame);
    /** The marker on the errand, and her lamp at the picture's edge when she is out of it. */
    const place = (w: GlasshouseWorld, state: GlasshouseState) => {
      const W = node.clientWidth, H = node.clientHeight, put = (el: HTMLElement | null, m: { x: number; y: number; ahead: boolean }, show: boolean, inset: [number, number, number]) => {
        if (!el) return;
        el.style.opacity = show ? "1" : "0";
        if (!show) return;
        // Behind him, the point is thrown to the nearer side.
        let x = m.ahead ? m.x : m.x < 0.5 ? 1.2 : -0.2, y = m.ahead ? m.y : 0.62;
        const off = !m.ahead || x < inset[0] || x > 1 - inset[0] || y < inset[1] || y > 1 - inset[2];
        // The label has a width of its own: on a phone it needs more of the edge.
        const side = Math.max(inset[0], Math.min(0.3, 54 / W));
        x = Math.max(side, Math.min(1 - side, x));
        y = Math.max(inset[1], Math.min(1 - inset[2], y));
        el.style.transform = `translate(${(x * W).toFixed(1)}px, ${(y * H).toFixed(1)}px)`;
        el.toggleAttribute("data-edge", off);
        el.style.setProperty("--turn", x <= inset[0] + 0.001 ? "180deg" : x >= 1 - inset[0] - 0.001 ? "0deg" : y > 0.5 ? "90deg" : "-90deg");
        return off;
      };
      const playing = state.phase === "play" && !state.done, e = w.errand(state);
      if (marker.current) {
        put(marker.current, e, playing && state.hidden < 0 && !state.work && (state.difficulty !== "hard" || state.elapsed % 12000 < 5000 || e.far < 6 || e.kind === "door"), [0.07, 0.2, 0.24]);
        const text = marker.current.querySelector("small");
        if (text) text.textContent = `${Math.max(1, Math.round(e.far))} m`;
      }
      const h = w.cast.lamp.at, m = w.mark(h.x, h.y, h.z), far = Math.hypot(state.her.x - state.hero.x, state.her.z - state.hero.z);
      const seen = m.ahead && m.x > 0.04 && m.x < 0.96;
      put(herMark.current, m, playing && !seen && far < (state.difficulty === "easy" ? 18 : state.difficulty === "normal" ? 13 : 9), [0.035, 0.3, 0.3]);
    };
    const hook = window as unknown as { __glasshouse?: unknown };
    if (process.env.NODE_ENV !== "production") hook.__glasshouse = () => world;
    return () => {
      if (process.env.NODE_ENV !== "production") delete hook.__glasshouse;
      disposed = true;
      cancelAnimationFrame(handle);
      delete node.dataset.shown;
      world?.dispose();
    };
  }, [mode, quality]);

  const key = useControlLabels("circe"), p = promptOf(s), caught = s.phase === "caught", mood = caught ? "hunt" : MOOD[s.her.mode];
  const work = s.work, dread = dreadOf(s), storm = s.storm, errand = errandOf(s).kind, last = s.lives <= 0;
  // What just happened, for a few seconds.
  const [said, setSaid] = useState({ text: s.feedback, on: true });
  useEffect(() => {
    setSaid({ text: s.feedback, on: true });
    const t = window.setTimeout(() => setSaid(v => ({ ...v, on: false })), 5200);
    return () => clearTimeout(t);
  }, [s.feedback]);
  const words = caught ? "Caught" : s.hidden >= 0 && s.her.mode === "lean" && s.her.fern === s.hidden ? "Don’t move" : s.her.mode === "rounds" && s.her.notice > 0.12 ? "She’s starting to see you" : WORDS[s.her.mode];

  return (
    <div
      ref={frameRef}
      className="sc-scene gh"
      data-mode={mode}
      data-mood={mood}
      data-hidden={s.hidden >= 0 || undefined}
      data-caught={caught || undefined}
      data-still={still || undefined}
      style={{ "--dread": (caught ? 0 : dread).toFixed(3), "--caught": caught ? Math.min(1, s.timer / RULES.caughtMs).toFixed(3) : "0" } as CSSProperties}
      onPointerDown={e => {
        if (mode !== "3d" || !active || (e.target as Element).closest("button, .gh-stick")) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, yaw: 0, pitch: 0 };
      }}
      onPointerMove={e => {
        const d = drag.current;
        if (!d || d.id !== e.pointerId) return;
        d.yaw -= (e.clientX - d.x) * 0.0045;
        d.pitch += (e.clientY - d.y) * 0.003;
        d.x = e.clientX;
        d.y = e.clientY;
      }}
      onPointerUp={e => { if (drag.current?.id === e.pointerId) drag.current = null; }}
      onLostPointerCapture={() => { drag.current = null; }}
    >
      {mode === "3d" ? <div ref={host} className="gh-stage" aria-hidden="true" /> : <GlasshousePlan {...props} />}
      <i className="gh-dread" aria-hidden="true" />
      {s.hidden >= 0 && mode === "3d" && <i className="gh-leaves" aria-hidden="true" />}
      {caught && <Cracks still={still} last={last} />}

      {mode === "3d" && <div ref={marker} className="gh-marker" data-kind={errand} aria-hidden="true"><i /><span>{ERRAND[errand]} <small /></span></div>}
      {mode === "3d" && <div ref={herMark} className="gh-her" aria-hidden="true"><i /></div>}

      <div className="gh-lamp" role="status">
        <LampIcon />
        <span>{words}</span>
        <i style={{ transform: `scaleX(${mood === "calm" ? s.her.notice : 1})` }} />
      </div>
      {s.phase === "play" && !s.done && storm.phase === "warning" && (
        <div className="gh-storm" role="status"><b>Lightning is coming</b><i style={{ transform: `scaleX(${Math.max(0, 1 - storm.timer / RULES.warnMs)})` }} /></div>
      )}
      {s.phase === "play" && !s.done && storm.phase === "calm" && storm.rain > 0.8 && s.her.mode !== "hunt" && <div className="gh-rain">Heavy rain. She can barely hear you run.</div>}

      <div className="gh-foot">
        <p className="gh-said" data-on={said.on && !caught || undefined}>{said.text}</p>
        {work ? (
          <div className="gh-work"><span>{work.kind === "take" ? `Taking the ${ITEMS.ward}` : "Breaking the glass"}</span><i><b style={{ transform: `scaleX(${work.done})` }} /></i></div>
        ) : p ? (
          <button type="button" className="gh-prompt" data-kind={p.kind} disabled={!active} onClick={() => props.act({ type: "use" })}><kbd>{key("interact") || "Space"}</kbd>{PROMPT[p.kind]}</button>
        ) : null}
      </div>
      <TouchStick view={view} active={active && !paused} />
      <button type="button" className="gh-run" aria-label="Hold to run" disabled={!active} data-on={s.hero.running || undefined} {...pointerBinding(input, "sprint")}>Run</button>
      <span className="sr-only">Quality {quality}</span>
    </div>
  );
}

function LampIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path d="M9.5 5.2a2.5 2.5 0 0 1 5 0M7.5 8h9l-1.2-2.4H8.7zM8 8l-.6 10.5h9.2L16 8M6.6 18.5h10.8v2H6.6z" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
      <path className="gh-flame" d="M12 10.2c1.7 2 2.3 3.1 2.3 4.2a2.3 2.3 0 0 1-4.6 0c0-1.1.6-2.2 2.3-4.2z" fill="currentColor" />
    </svg>
  );
}

/** Her hands on him and the glass closing: cracks of frost from the edges in, and then nothing. */
function Cracks({ still, last }: { still: boolean; last: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const node = canvas.current, c = node?.getContext("2d");
    if (!node || !c) return;
    const W = (node.width = 1280), H = (node.height = 720), lines: { x: number; y: number; a: number; l: number; at: number; w: number }[] = [];
    // Each crack starts at the edge and forks its way toward the middle.
    const grow = (x: number, y: number, a: number, at: number, w: number, depth: number) => {
      for (let i = 0; i < 7 - depth && w > 0.3; i++) {
        const l = 26 + Math.random() * 62, turn = a + (Math.random() - 0.5) * 0.9;
        lines.push({ x, y, a: turn, l, at, w });
        x += Math.cos(turn) * l;
        y += Math.sin(turn) * l;
        at += 0.05;
        w *= 0.86;
        if (depth < 3 && Math.random() < 0.55) grow(x, y, turn + (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.6), at, w * 0.7, depth + 1);
      }
    };
    for (let i = 0; i < 16; i++) {
      const t = (i / 16) * Math.PI * 2, x = W / 2 + Math.cos(t) * W * 0.56, y = H / 2 + Math.sin(t) * H * 0.58;
      grow(x, y, Math.atan2(H / 2 - y, W / 2 - x), Math.random() * 0.3, 2.6, 0);
    }
    let handle = 0;
    const start = performance.now(), draw = () => {
      const k = still ? 9 : (performance.now() - start - 700) / 1500;
      c.clearRect(0, 0, W, H);
      const frost = c.createRadialGradient(W / 2, H / 2, H * Math.max(0.12, 0.75 - 0.5 * Math.max(0, k)), W / 2, H / 2, W * 0.62);
      frost.addColorStop(0, "rgba(200,240,240,0)");
      frost.addColorStop(1, `rgba(196,238,240,${Math.max(0, Math.min(0.72, k * 0.8))})`);
      c.fillStyle = frost;
      c.fillRect(0, 0, W, H);
      c.lineCap = "round";
      for (const l of lines) {
        const g = Math.max(0, Math.min(1, (k - l.at) / 0.08));
        if (!g) continue;
        const x = l.x + Math.cos(l.a) * l.l * g, y = l.y + Math.sin(l.a) * l.l * g;
        c.strokeStyle = "rgba(6,20,26,.55)"; c.lineWidth = l.w + 1.6; c.beginPath(); c.moveTo(l.x + 1.5, l.y + 1.5); c.lineTo(x + 1.5, y + 1.5); c.stroke();
        c.strokeStyle = "rgba(232,255,252,.92)"; c.lineWidth = l.w; c.beginPath(); c.moveTo(l.x, l.y); c.lineTo(x, y); c.stroke();
      }
      if (k < 1.6) handle = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(handle);
  }, [still]);
  return <div className="gh-caught"><canvas ref={canvas} aria-hidden="true" /><p>{last ? "She has you" : "Caught"}</p></div>;
}

/** Thumbs: a stick wherever the left thumb lands on it. */
function TouchStick({ view, active }: { view: RefObject<GlassView>; active: boolean }) {
  const knob = useRef<HTMLElement>(null), from = useRef<{ id: number; x: number; y: number } | null>(null);
  const end = () => { from.current = null; view.current.touch = null; if (knob.current) knob.current.style.transform = ""; };
  useEffect(() => { if (!active) end(); }, [active]);
  return (
    <div
      className="gh-stick"
      aria-label="Walk"
      onPointerDown={e => {
        if (!active) return;
        const box = e.currentTarget.getBoundingClientRect();
        e.currentTarget.setPointerCapture(e.pointerId);
        from.current = { id: e.pointerId, x: box.left + box.width / 2, y: box.top + box.height / 2 };
        push(e.clientX, e.clientY);
      }}
      onPointerMove={e => from.current?.id === e.pointerId && push(e.clientX, e.clientY)}
      onPointerUp={end}
      onLostPointerCapture={end}
    ><i ref={knob as RefObject<HTMLElement>} /></div>
  );
  function push(x: number, y: number) {
    const f = from.current;
    if (!f) return;
    const dx = (x - f.x) / 46, dy = (y - f.y) / 46, l = Math.max(1, Math.hypot(dx, dy));
    view.current.touch = { x: dx / l, y: dy / l };
    if (knob.current) knob.current.style.transform = `translate(${(dx / l) * 34}px, ${(dy / l) * 34}px)`;
  }
}

/** Without WebGL: the glasshouse from above, with everything the rules need on it. North is up, so "forward" is up the page. */
function GlasshousePlan({ state, paused, still, effects, quality, view, onReady }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null), latest = useRef(state);
  latest.current = state;
  useEffect(() => { view.current.yaw = Math.PI; }, [view]);
  useSceneLoop(canvas, { paused, still, effects, quality }, f => {
    const s = latest.current, c = f.c, u = Math.min((f.h * 0.8) / (ROWS * CELL), (f.w * 0.92) / (COLS * CELL)), X = (x: number) => f.w / 2 + x * u, Y = (z: number) => f.h * 0.55 + z * u;
    c.fillStyle = "#0b0f14";
    c.fillRect(0, 0, f.w, f.h);
    c.fillStyle = s.storm.phase === "flash" ? "#6d7a90" : "#232a2c";
    c.fillRect(X(cellX(0) - CELL / 2), Y(cellZ(0) - CELL / 2), COLS * CELL * u, ROWS * CELL * u);
    // Her lamp first, so the beds and hedges stand over it.
    const lamp = { rounds: "160,112,255", listen: "255,166,46", look: "255,166,46", search: "255,166,46", lean: "255,166,46", hunt: "255,40,20" }[s.her.mode];
    const hx = X(s.her.x), hy = Y(s.her.z), a = Math.PI / 2 - s.her.face, glow = c.createRadialGradient(hx, hy, 0, hx, hy, 10 * u);
    glow.addColorStop(0, `rgba(${lamp},.75)`);
    glow.addColorStop(1, `rgba(${lamp},0)`);
    c.fillStyle = glow;
    c.beginPath(); c.moveTo(hx, hy); c.arc(hx, hy, 10 * u, a - RULES.view, a + RULES.view); c.fill();
    PLAN.forEach((line, r) => [...line].forEach((mark, i) => {
      if (mark === "." || mark === "c" || mark === "g") return;
      c.fillStyle = mark === "#" ? "#1d4a2a" : mark === "f" ? "#4f9a4a" : mark === "B" ? "#7a5836" : mark === "o" ? "#8a9a94" : "#3a5f38";
      const d = mark === "o" ? CELL * 0.4 : CELL * 0.98;
      c.fillRect(X(cellX(i) - d / 2), Y(cellZ(r) - d / 2), d * u, d * u);
    }));
    const dot = (x: number, z: number, r: number, fill: string, edge?: string) => { c.beginPath(); c.arc(X(x), Y(z), r * u, 0, 7); c.fillStyle = fill; c.fill(); if (edge) { c.lineWidth = 2; c.strokeStyle = edge; c.stroke(); } };
    FIGURES_OF_GLASS.forEach(p => dot(p.x, p.z, 0.3, "#9fc4cc55", "#cfe8ee"));
    s.crew.forEach(m => !m.free && dot(CREW_SPOTS[m.spot].x, CREW_SPOTS[m.spot].z, 0.42, "#7dffd2", "#fff"));
    s.sprigs.forEach(p => !p.taken && dot(BEDS[p.bed].x, BEDS[p.bed].z, 0.36, "#d8fff2", "#7dffd2"));
    dot(DOOR.x, DOOR.z, 0.6, s.freed >= s.crew.length ? "#7dffd2" : "#59636b");
    if (s.difficulty === "easy" || s.practice) {
      c.strokeStyle = "#7dffd288"; c.lineWidth = 2; c.setLineDash([6, 8]); c.beginPath(); c.moveTo(X(s.hero.x), Y(s.hero.z));
      for (const p of route(s.hero, errandOf(s))) c.lineTo(X(p.x), Y(p.z));
      c.stroke(); c.setLineDash([]);
    }
    if (s.hidden >= 0) dot(FERNS[s.hidden].x, FERNS[s.hidden].z, 0.3, "#ffe6ad");
    else dot(s.hero.x, s.hero.z, 0.36, "#ffe6ad", s.carrying ? "#7dffd2" : "#5a3a10");
    dot(s.her.x, s.her.z, 0.42, `rgb(${lamp})`, "#fff");
  }, onReady);
  return <canvas ref={canvas} className="sc-canvas" aria-label="A plan of the glasshouse" />;
}
