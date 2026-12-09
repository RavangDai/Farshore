"use client";

import { useEffect, useLayoutEffect, useMemo, useSyncExternalStore, type PointerEvent } from "react";
import { getBindings, keysFor, keyLabel, serverBindings, subscribeBindings } from "./bindings";
import { InputManager, type InputOptions } from "./manager";
import { profiles, type Action, type ProfileId } from "./profiles";
import { useHudPreferences } from "./hud-preferences";

export function useGameInput(profile: ProfileId, options: InputOptions) {
  const input = useMemo(() => new InputManager(profile), [profile]);
  const { sensitivity } = useHudPreferences();
  useLayoutEffect(() => { input.configure({ ...options, sensitivity }); });
  useEffect(() => input.attach(), [input]);
  return input;
}

export const useBindings = () => useSyncExternalStore(subscribeBindings, getBindings, serverBindings);

export function useControlLabels(profile: ProfileId) {
  const bindings = useBindings();
  return (action: Action) => {
    const control = profiles[profile].controls.find(item => item.action === action);
    const code = control && keysFor(profile, control, bindings)[0];
    return code ? keyLabel(code) : "";
  };
}

export function pointerBinding(input: InputManager, action: Action) {
  return {
    onPointerDown(event: PointerEvent<HTMLButtonElement>) {
      if (event.button !== 0) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      input.press(`pointer:${event.pointerId}`, action, event.pointerType === "touch" ? "touch" : "pointer");
    },
    onPointerUp(event: PointerEvent<HTMLButtonElement>) { input.release(`pointer:${event.pointerId}`); },
    onLostPointerCapture(event: PointerEvent<HTMLButtonElement>) { input.release(`pointer:${event.pointerId}`, true); },
  };
}
