"use client";
import { useEffect, useRef, useState } from "react";
import type { WindState } from "../../../lib/encounters/odyssey-games";
import { crosswindAt } from "../../../lib/encounters/odyssey-games";
import type { InputManager } from "../../../systems/input/manager";
import { pointerBinding } from "../../../systems/input/use-input";
import type { TrialId } from "../../../lib/arcade/arcade";
import type { VoyageTier } from "../../../lib/story/voyage-quality";
import type { SceneQuality } from "../../../lib/render/scene-kit";
import type { GaleStage } from "../../../engine/trials/gale-stage";
import { ShipIcon, WindIcon, WindScene, windKnots } from "./wind-scene";
import { STAGE_TIER, usePainted, useSeaStage } from "./use-sea-stage";

/**
 * The Gale Reaches at sea (engine/trials/gale-stage.ts): the round's readouts over a stage in three dimensions.
 * The painted channel (wind-scene.tsx) stands in on the Lite setting, without WebGL 2, or if the stage cannot load.
 */

type Props = {
  state: WindState;
  active: boolean;
  paused: boolean;
  still: boolean;
  effects: number;
  quality: SceneQuality;
  shake: number;
  input: InputManager;
  /** Islands cleared so far: the ship wears their marks. */
  cleared?: readonly TrialId[];
  onReady?: () => void;
};

export function GaleScene(props: Props) {
  const [painted, fail] = usePainted("aeolus", props.quality);
  if (painted || props.quality === "lite") return <WindScene {...props} />;
  return <GaleAtSea {...props} tier={STAGE_TIER[props.quality]} onFail={fail} />;
}

type Pop = { id: number; text: string; tone: string };

function GaleAtSea({ state, active, paused, still, effects, shake, input, cleared = [], tier, onReady, onFail }: Props & { tier: VoyageTier; onFail: () => void }) {
  const wears = cleared.join(",");
  const { host, shown } = useSeaStage<WindState, GaleStage>(`aeolus|${tier}|${wears}`, async () => {
    const { GaleStage } = await import("../../../engine/trials/gale-stage");
    return at => new GaleStage(at, { tier, cleared: wears ? (wears.split(",") as TrialId[]) : [] });
  }, { state, paused, still, effects, shake, onReady, onFail });

  const s = state, lives = Math.max(0, 3 - s.hits), gate = Math.min(s.gatesTotal, s.gatesPassed + (s.done ? 0 : 1)), knots = windKnots(s);
  const pops = usePops(s, still);
  return (
    <div className="sc-scene sc-wind aeo aeo-sea" data-mood={s.mood} data-shown={shown || undefined}>
      <div ref={host} className="aeo-stage" aria-hidden="true" />
      <div className="aeo-bar">
        <span className="aeo-ships" aria-label={`Hull: ${lives} of 3`}>
          {[0, 1, 2].map(i => <ShipIcon key={i} on={i < lives} />)}
        </span>
        <i className="aeo-sep" aria-hidden="true" />
        <span className="aeo-gate" aria-label={`Gate ${gate} of ${s.gatesTotal}`}>Gate {gate}/{s.gatesTotal}</span>
        <i className="aeo-sep" aria-hidden="true" />
        <span className="aeo-wind" data-cross={!!crosswindAt(s) || undefined} aria-label={`Wind ${knots} knots`}><WindIcon /> Wind {knots} kn</span>
      </div>
      <div className="aeo-pops" aria-hidden="true">
        {pops.map(p => <b key={p.id} data-tone={p.tone}>{p.text}</b>)}
      </div>
      <div className="aeo-touch">
        <div className="aeo-helm aeo-helm-side">
          <button aria-label="Steer left" disabled={!active} data-on={s.steer < 0 || undefined} {...pointerBinding(input, "left")}>◀</button>
          <button aria-label="Steer right" disabled={!active} data-on={s.steer > 0 || undefined} {...pointerBinding(input, "right")}>▶</button>
        </div>
        <button className="aeo-sail" aria-label="Hold for full sail" disabled={!active} data-on={s.sail || undefined} {...pointerBinding(input, "sail")}>Sail</button>
      </div>
    </div>
  );
}

/** What just happened, in a word over the water: each stands for a second and a half. */
function usePops(s: WindState, still: boolean): Pop[] {
  const [pops, setPops] = useState<Pop[]>([]);
  const was = useRef({ hits: s.hits, blessings: s.blessings, gates: s.gatesPassed, perfect: s.perfectPasses, winds: s.windCount, id: 0 });
  useEffect(() => {
    const w = was.current, add: [string, string][] = [];
    if (s.hits > w.hits) add.push(["Hull struck", "hurt"]);
    if (s.blessings > w.blessings) add.push(/shipwright/i.test(s.feedback) ? ["Hull mended", "mend"] : ["Fair wind", "gold"]);
    if (s.gatesPassed > w.gates) add.push(s.perfectPasses > w.perfect ? ["Perfect +125", "gold"] : ["+50", "gate"]);
    if (s.windCount > w.winds) add.push(["Crosswind", "cross"]);
    w.hits = s.hits; w.blessings = s.blessings; w.gates = s.gatesPassed; w.perfect = s.perfectPasses; w.winds = s.windCount;
    if (!add.length) return;
    const born = add.map(([text, tone]) => ({ id: ++w.id, text, tone }));
    setPops(p => [...p, ...born].slice(-3));
    const last = w.id;
    const timer = window.setTimeout(() => setPops(p => p.filter(q => q.id > last)), still ? 1100 : 1500);
    void timer;
  }, [s.hits, s.blessings, s.gatesPassed, s.perfectPasses, s.windCount, s.feedback, still]);
  return pops;
}
