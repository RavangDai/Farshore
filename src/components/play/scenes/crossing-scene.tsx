"use client";
import { useRef } from "react";
import type { AdventureAction, RaftState } from "../../../lib/encounters/odyssey-games";
import type { VoyageTier } from "../../../lib/story/voyage-quality";
import type { SceneQuality } from "../../../lib/render/scene-kit";
import type { RaftStage } from "../../../engine/trials/raft-stage";
import { RaftReadouts, RaftScene } from "./raft-scene";
import { STAGE_TIER, usePainted, useSeaStage } from "./use-sea-stage";

/**
 * The Driftwreck Crossing at sea (engine/trials/raft-stage.ts): the round's readouts over a stage in three dimensions.
 * The painted crossing (raft-scene.tsx) stands in on the Lite setting, without WebGL 2, or if the stage cannot load.
 */

type Props = {
  state: RaftState;
  active: boolean;
  paused: boolean;
  still: boolean;
  effects: number;
  quality: SceneQuality;
  shake: number;
  act: (a: AdventureAction) => void;
  onReady?: () => void;
};

export function CrossingScene(props: Props) {
  const [painted, fail] = usePainted("calypso", props.quality);
  if (painted || props.quality === "lite") return <RaftScene {...props} />;
  return <CrossingAtSea {...props} tier={STAGE_TIER[props.quality]} onFail={fail} />;
}

function CrossingAtSea({ state, active, paused, still, effects, shake, act, tier, onReady, onFail }: Props & { tier: VoyageTier; onFail: () => void }) {
  const mist = useRef<HTMLDivElement>(null);
  const { host, shown } = useSeaStage<RaftState, RaftStage>(`calypso|${tier}`, async () => {
    const { RaftStage } = await import("../../../engine/trials/raft-stage");
    return at => new RaftStage(at, { tier });
  }, { state, paused, still, effects, shake, onReady, onFail, onDraw: stage => { if (mist.current) mist.current.style.opacity = String(stage.veil); } });
  return (
    <div className="sc-scene sc-raft sc-sea" data-shown={shown || undefined}>
      <div ref={host} className="sc-stage" aria-hidden="true" />
      <div ref={mist} className="sc-mist" aria-hidden="true" />
      <RaftReadouts state={state} active={active} act={act} />
    </div>
  );
}
