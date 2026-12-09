import { Gamepad2 } from "lucide-react";
import type { CSSProperties } from "react";
import type { GlyphStyle } from "../../systems/input/hud-preferences";
import type { InputManager } from "../../systems/input/manager";
import type { PadControl } from "../../systems/input/profiles";
import { Keycap } from "./keycap";

const face = {
  generic: ["1", "2", "3", "4", "L", "R"],
  xbox: ["A", "B", "X", "Y", "LB", "RB"],
  playstation: ["×", "○", "□", "△", "L1", "R1"],
};
const spoken = { "×": "Cross", "○": "Circle", "□": "Square", "△": "Triangle" };
const arrows = { up: "↑", down: "↓", left: "←", right: "→" };

export function ControllerGlyph({ button, style, input, recommended }: {
  button: PadControl; style: GlyphStyle; input?: InputManager; recommended?: boolean;
}) {
  const id = input?.getPadName() ?? "";
  const skin = style === "auto"
    ? /playstation|dualshock|dualsense|054c|sony/i.test(id) ? "playstation" : /xbox|xinput|045e/i.test(id) ? "xbox" : "generic"
    : style;
  const direction = button in arrows ? button as keyof typeof arrows : null;
  const label = direction ? arrows[direction]
    : button === "b9" ? skin === "playstation" ? "Options" : skin === "xbox" ? "Menu" : "Start"
      : face[skin][Number(button.slice(1))];
  const asset = direction ? skin === "xbox" ? `xbox-${direction}` : `stick-${direction}`
    : skin === "xbox" && label ? `xbox-${label.toLowerCase()}` : null;
  return <Keycap input={input} code={`pad:${button}`} name={direction ? `Stick or D-pad ${direction}` : spoken[label as keyof typeof spoken] ?? label} recommended={recommended}>
    {asset ? <span className="fh-glyph" aria-hidden="true" style={{ "--fh-glyph": `url("/assets/hud/controllers/${asset}.svg")` } as CSSProperties} />
      : label || <Gamepad2 size={14} />}
  </Keycap>;
}
