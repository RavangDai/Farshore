import { ArrowLeft, RotateCcw } from "lucide-react";
import type { TrialId } from "../../lib/arcade/arcade";
import type { GameAction, GameState } from "../../lib/arcade/arcade-runtime";
import { HOW_TO } from "../../lib/arcade/how-to";
import { GlassButton, GlassLayers } from "../glass/liquid";

export const DEMO_DURATION_MS = 30_000;

type Hint = { control: string; prompt: string; touch: string };

const HINTS: Record<TrialId, readonly Hint[]> = {
  lotus: [{ control: "move", prompt: "Walk to a sailor", touch: "Use the arrows to walk to a sailor" }],
  cyclops: [
    { control: "lane", prompt: "Change lanes", touch: "Swipe sideways to change lanes" },
    { control: "jump", prompt: "Jump over low obstacles", touch: "Swipe up to jump" },
    { control: "slide", prompt: "Slide under beams", touch: "Swipe down to slide" },
  ],
  aeolus: [
    { control: "steer", prompt: "Steer between the buoys", touch: "Hold an arrow to steer between the buoys" },
    { control: "sail", prompt: "Hold for full sail", touch: "Hold Sail to speed up" },
  ],
  circe: [
    { control: "column", prompt: "Move the falling potions", touch: "Use the arrows to move the potions" },
    { control: "rotate", prompt: "Rotate their colours", touch: "Tap Rotate to turn the colours" },
    { control: "drop", prompt: "Drop to line up three colours", touch: "Tap Pour to line up three colours" },
  ],
  sirens: [],
  scylla: [
    { control: "row", prompt: "Hold to row away from the whirlpool", touch: "Hold Row to pull away from the whirlpool" },
    { control: "guard", prompt: "Guard the glowing lane", touch: "Use the shield arrows to guard the glowing lane" },
  ],
  calypso: [
    { control: "hop", prompt: "Hop onto the next timber", touch: "Tap the up arrow to hop onto the next timber" },
    { control: "side", prompt: "Step along your timber", touch: "Tap a side arrow to step along your timber" },
  ],
  bow: [
    { control: "aim", prompt: "Aim through the axes", touch: "Drag to aim through the axes" },
    { control: "draw", prompt: "Hold to draw the bow", touch: "Hold Draw to pull the string" },
    { control: "loose", prompt: "Release to shoot", touch: "Let go of Draw to shoot" },
  ],
};

const OBJECTIVES: Record<TrialId, string> = {
  lotus: "Find a sailor and bring them back to the ship",
  cyclops: "Read the next obstacle and dodge it",
  aeolus: "Sail between the golden buoys",
  circe: "Match three potions of the same colour",
  sirens: "Play each note as it reaches the golden line",
  scylla: "Row between strikes and guard as they land",
  calypso: "Hop away when a timber starts to glow",
  bow: "Aim into the wind and try another shot",
};

/** Inputs come from the same action path for keyboard and touch. */
export function demoControl(id: TrialId, action: GameAction): string | undefined {
  switch (action.type) {
    case "move":
      if (id === "lotus") return "move";
      if (id === "cyclops") return action.dx ? "lane" : undefined;
      if (id === "calypso") return action.dx ? "side" : "dy" in action && action.dy < 0 ? "hop" : undefined;
      return undefined;
    case "steer": return action.dir ? "steer" : undefined;
    case "row":
    case "sail": return action.held ? action.type : undefined;
    case "guard-step": return "guard";
    case "sight": return "aim";
    case "draw": return action.held ? "draw" : "loose";
    default: return action.type;
  }
}

export function DemoGuide({ title, round, practiced, status, onReplay, onExit, onResume }: {
  title: string;
  round: GameState;
  practiced: ReadonlySet<string>;
  status: "loading" | "playing" | "paused" | "complete";
  onReplay: () => void;
  onExit: () => void;
  onResume: () => void;
}) {
  const hint = HINTS[round.id].find(item => !practiced.has(item.control));
  const carrying = round.id === "lotus" && "carrying" in round && round.carrying;
  const prompt = carrying ? "Lead the sailor back to the ship" : hint?.prompt ?? OBJECTIVES[round.id];
  const touch = round.id === "sirens" ? "Tap a string when its note reaches the golden line" : carrying ? prompt : hint?.touch ?? prompt;
  const controls = HOW_TO[round.id].controls;
  const keys = round.id === "sirens" ? controls.flatMap(control => control.keys) : controls.find(control => control.id === hint?.control)?.keys;
  return <div className="fs-demo-ui" data-status={status}>
    <header className="fs-demo-toolbar">
      <div className="fs-demo-name"><span>Demo</span><h1>{title}</h1></div>
      <div className="fs-demo-actions">
        <GlassButton size="sm" id="fs-demo-replay" onClick={onReplay}><RotateCcw size={15} aria-hidden="true" />Replay</GlassButton>
        <GlassButton size="sm" variant="smoked" onClick={onExit}><ArrowLeft size={16} aria-hidden="true" />Exit demo</GlassButton>
      </div>
    </header>
    <div className="fs-demo-hint" data-lg="frosted">
      <GlassLayers preset="frosted" />
      <div role="status">
        {status === "playing" ? <>
          <p className="fs-demo-keyboard">{keys && <span>{keys.map(key => <kbd key={key}>{key}</kbd>)}</span>}{prompt}</p>
          <p className="fs-demo-touch">{touch}</p>
        </> : <p>{status === "complete" ? "Demo complete" : status === "paused" ? "Demo paused" : "Preparing demo…"}</p>}
      </div>
      {status === "paused" && <GlassButton size="sm" variant="primary" onClick={onResume}>Resume</GlassButton>}
    </div>
  </div>;
}
