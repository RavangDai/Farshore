"use client";
import { useRef } from "react";
import type { Action, StraitState } from "../../../lib/encounters/mythic";
import { straitTuning } from "../../../lib/encounters/scylla-boss";
import { LANE_NAMES } from "../../../lib/render/strait-world";
import type { VoyageTier } from "../../../lib/story/voyage-quality";
import type { SceneQuality } from "../../../lib/render/scene-kit";
import type { InputManager } from "../../../systems/input/manager";
import type { StraitStage } from "../../../engine/trials/strait-stage";
import { StraitReadouts, StraitScene, warnedStrike } from "./strait-scene";
import { STAGE_TIER, usePainted, useSeaStage } from "./use-sea-stage";

/**
 * The Gullet Strait at sea (engine/trials/strait-stage.ts): the round's readouts, and the marks that say where a
 * strike will land, over a stage in three dimensions. The painted strait (strait-scene.tsx) stands in on the Lite
 * setting, without WebGL 2, or if the stage cannot load.
 */

type Props = {
  state: StraitState;
  active: boolean;
  paused: boolean;
  still: boolean;
  effects: number;
  quality: SceneQuality;
  shake: number;
  act: (action: Action) => void;
  input: InputManager;
  onReady?: () => void;
};

export function GulletScene(props: Props) {
  const [painted, fail] = usePainted("scylla", props.quality);
  if (painted || props.quality === "lite") return <StraitScene {...props} />;
  return <GulletAtSea {...props} tier={STAGE_TIER[props.quality]} onFail={fail} />;
}

type Pop = { text: string; sub: string; lane: number; born: number; colour: string; big: boolean };

function GulletAtSea({ state, active, paused, still, effects, shake, act, input, tier, onReady, onFail }: Props & { tier: VoyageTier; onFail: () => void }) {
  const marks = useRef<HTMLCanvasElement>(null), bands = useRef<(HTMLButtonElement | null)[]>([]);
  const latest = useRef(state), pops = useRef<{ list: Pop[]; judged: number }>({ list: [], judged: state.judge?.seq ?? 0 });
  latest.current = state;
  const { host, shown } = useSeaStage<StraitState, StraitStage>(`scylla|${tier}`, async () => {
    const { StraitStage } = await import("../../../engine/trials/strait-stage");
    return at => new StraitStage(at, { tier });
  }, {
    state, paused, still, effects, shake, onReady, onFail,
    onDraw: stage => {
      const s = latest.current, { lanes, ends } = stage.signs, half = Math.abs(lanes[0].y - lanes[2].y) / 4;
      bands.current.forEach((band, lane) => {
        if (!band) return;
        const from = Math.max(0, lanes[lane].x - half * 0.7), to = Math.min(1, Math.max(ends[lane].x + 0.14, from + 0.12)), y = lanes[lane].y;
        band.style.left = `${from * 100}%`;
        band.style.width = `${(to - from) * 100}%`;
        band.style.top = `${(y - half) * 100}%`;
        band.style.height = `${half * 200}%`;
      });
      if (marks.current) drawMarks(marks.current, stage, s, pops.current, still);
    },
  });
  const warned = warnedStrike(state);
  return (
    <div className="sc-scene sc-strait2 sc-sea" data-shown={shown || undefined} data-phase={state.phase} data-rowing={state.rowing || undefined}>
      <div ref={host} className="sc-stage" aria-hidden="true" />
      <canvas ref={marks} className="sc-canvas" aria-hidden="true" />
      {/* Tap a lane to raise the shield there; the lanes travel with the ship. */}
      <div className="st2-lanes" role="group" aria-label="Shield lanes">
        {LANE_NAMES.map((name, lane) => (
          <button
            key={lane}
            ref={node => { bands.current[lane] = node; }}
            type="button"
            tabIndex={-1}
            className="st2-lane"
            data-on={state.guard === lane || undefined}
            data-warned={warned?.lane === lane || undefined}
            disabled={!active}
            aria-label={`Raise the shield ${name.toLowerCase()}`}
            onPointerDown={e => {
              e.preventDefault();
              act({ type: "guard", lane });
            }}
          />
        ))}
      </div>
      <StraitReadouts state={state} active={active} input={input} />
    </div>
  );
}

/** Where to block and when: a ring closing round each warned lane's place off the bow, and what the last strike came to. */
function drawMarks(canvas: HTMLCanvasElement, stage: StraitStage, s: StraitState, said: { list: Pop[]; judged: number }, still: boolean) {
  const w = canvas.clientWidth, h = canvas.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const c = canvas.getContext("2d");
  if (!c) return;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, h);
  const { signs, now } = stage, metre = signs.metre * h, perfect = straitTuning(s.difficulty, s.practice).perfectMs, real = performance.now();
  // Struck: the edges of the picture redden.
  if (stage.wound > 0.02) {
    const g = c.createRadialGradient(w / 2, h / 2, h * 0.45, w / 2, h / 2, h * 1.05);
    g.addColorStop(0, "rgba(190,36,40,0)");
    g.addColorStop(1, `rgba(190,36,40,${0.4 * stage.wound})`);
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  }
  const font = Math.max(12, Math.min(20, h * 0.024));
  c.textAlign = "center";
  if (!s.done) for (const a of s.attacks) {
    if (a.result || now < a.warnAt || now > a.hitAt) continue;
    const u = (now - a.warnAt) / (a.hitAt - a.warnAt), left = a.hitAt - now, chance = left <= perfect;
    const x = signs.lanes[a.lane].x * w, y = signs.lanes[a.lane].y * h, r = metre * 1.62;
    c.strokeStyle = "rgba(230,205,255,0.5)";
    c.lineWidth = 1.5;
    c.setLineDash([5, 5]);
    c.beginPath();
    c.ellipse(x, y, r * 0.8, r, 0, 0, 7);
    c.stroke();
    c.setLineDash([]);
    c.strokeStyle = chance ? "rgba(255,238,170,1)" : `rgba(255,214,120,${0.6 + 0.4 * u})`;
    c.lineWidth = chance ? 4.5 : 3;
    c.beginPath();
    c.ellipse(x, y, r * 0.8 + 3, r + 3, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * u);
    c.stroke();
    say(c, chance ? "Now!" : LANE_NAMES[a.lane], x + r * 0.8 + font * 0.9, y + font * 0.35, font, chance ? "#ffe9a8" : "#ead9ff", "left");
  }
  const j = s.judge;
  if (j && j.seq !== said.judged) {
    said.judged = j.seq;
    said.list.push(j.grade === "hit"
      ? { text: "Hull struck", sub: `${Math.max(0, 5 - s.hits)} left`, lane: j.lane, born: real, colour: "#ff9a8c", big: false }
      : { text: j.grade === "perfect" ? "Perfect parry" : "Blocked", sub: j.grade === "perfect" ? "+250, surge" : "+100", lane: j.lane, born: real, colour: j.grade === "perfect" ? "#ffe08a" : "#f4ead2", big: j.grade === "perfect" });
  } else if (!j) said.judged = 0;
  said.list = said.list.filter(p => real - p.born < 1000);
  for (const p of said.list) {
    const k = (real - p.born) / 1000;
    c.globalAlpha = k < 0.1 ? k / 0.1 : 1 - Math.max(0, k - 0.6) / 0.4;
    const x = signs.lanes[p.lane].x * w, y = signs.lanes[p.lane].y * h - metre * 1.9 - (still ? 0 : k * 26), size = font * (p.big ? 1.6 : 1.3);
    say(c, p.text, x, y, size, p.colour, "center");
    say(c, p.sub, x, y + size * 0.95, font * 0.95, "#fff4d6", "center", '"Inter Variable", system-ui, sans-serif');
    c.globalAlpha = 1;
  }
}

function say(c: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, colour: string, align: CanvasTextAlign, face = '"Cinzel Variable", "Cinzel", serif') {
  c.font = `700 ${size}px ${face}`;
  c.textAlign = align;
  c.lineJoin = "round";
  c.lineWidth = size * 0.24;
  c.strokeStyle = "rgba(8,5,16,0.8)";
  c.strokeText(text, x, y);
  c.fillStyle = colour;
  c.fillText(text, x, y);
}
