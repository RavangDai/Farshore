"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { keyLabel } from "../../systems/input/bindings";
import type { InputManager } from "../../systems/input/manager";

const unpressed = () => false;
const idleSubscribe = () => () => {};

export function Keycap({ input, code, children, name, actionLabel, recommended, unavailable, rebinding, previewPressed, small }: {
  input?: InputManager;
  code?: string;
  children?: ReactNode;
  name?: string;
  actionLabel?: string;
  recommended?: boolean;
  unavailable?: boolean;
  rebinding?: boolean;
  previewPressed?: boolean;
  small?: boolean;
}) {
  const pressed = useSyncExternalStore(input?.subscribe ?? idleSubscribe, () => !!code && !!input?.physicalHeld(code), unpressed);
  const label = name ?? (code ? keyLabel(code, input?.getLayout()) : "");
  const description = [label, actionLabel, unavailable ? "unavailable" : undefined].filter(Boolean).join(", ");
  return <kbd className="fh-key" data-code={code} data-pressed={pressed || previewPressed === true} data-recommended={recommended || undefined}
    data-wide={!children && label.length > 2 || undefined} data-small={small || undefined}
    data-rebinding={rebinding || undefined} data-unavailable={unavailable || undefined}
    aria-label={description} title={description}>
    <span className="fh-key-face"><span className="fh-key-legend">{children ?? label}</span></span>
  </kbd>;
}
