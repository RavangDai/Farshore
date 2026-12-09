import { inspectorControl, profiles, type Action, type Control, type ProfileId } from "./profiles.ts";

export const BINDINGS_KEY = "farshore-input-bindings-v1";
export type BindingSlot = 0 | 1;
export type Bindings = Partial<Record<ProfileId, Partial<Record<Action, Partial<Record<BindingSlot, string>>>>>>;
const listeners = new Set<() => void>();
const empty: Bindings = {};
let bindings: Bindings | undefined;

export const getBindings = (): Bindings => {
  if (bindings) return bindings;
  if (typeof window === "undefined") return empty;
  try { return bindings = JSON.parse(localStorage.getItem(BINDINGS_KEY) ?? "{}") || {}; }
  catch { return bindings = {}; }
};
export const serverBindings = () => empty;
export function subscribeBindings(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

const special: Record<string, string> = {
  " ": "Space", Spacebar: "Space", Esc: "Escape", Up: "ArrowUp", Down: "ArrowDown", Left: "ArrowLeft", Right: "ArrowRight",
  Shift: "ShiftLeft", Control: "ControlLeft", Alt: "AltLeft", "[": "BracketLeft", "]": "BracketRight",
  ",": "Comma", ".": "Period", "/": "Slash", ";": "Semicolon", "'": "Quote", "\\": "Backslash", "-": "Minus", "=": "Equal",
};
export function keyboardCode(event: Pick<KeyboardEvent, "code" | "key">) {
  if (event.code && event.code !== "Unidentified") return event.code;
  const key = event.key;
  if (!key || key === "Unidentified") return "";
  if (/^[a-z]$/i.test(key)) return `Key${key.toUpperCase()}`;
  if (/^\d$/.test(key)) return `Digit${key}`;
  return special[key] ?? key;
}

const labels: Record<string, string> = {
  ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", Escape: "Esc",
  ShiftLeft: "Shift", ShiftRight: "R Shift", ControlLeft: "Ctrl", ControlRight: "R Ctrl",
  BracketLeft: "[", BracketRight: "]", Comma: ",", Period: ".", Slash: "/", Semicolon: ";", Quote: "'", Backslash: "\\",
  Minus: "−", Equal: "=", Backquote: "`", CapsLock: "Caps Lock",
};
export function keyLabel(code: string, layout?: ReadonlyMap<string, string>) {
  if (/^Key[A-Z]$/.test(code) || /^Digit\d$/.test(code)) return (layout?.get(code) ?? code.replace(/^(Key|Digit)/, "")).toUpperCase();
  return labels[code] ?? code.replace(/^Numpad(.+)/, "Num $1");
}

export function controlsFor(profile: ProfileId, lab = false): readonly Control[] {
  return lab ? [...profiles[profile].controls, inspectorControl] : profiles[profile].controls;
}

export function bindingAt(profile: ProfileId, control: Control, slot: BindingSlot, overrides: Bindings) {
  const custom = overrides[profile]?.[control.action]?.[slot];
  return !control.fixed && typeof custom === "string" ? custom : control.keys[slot];
}
export function keysFor(profile: ProfileId, control: Control, overrides: Bindings) {
  return [...new Set([bindingAt(profile, control, 0, overrides), bindingAt(profile, control, 1, overrides), ...control.keys.slice(2)].filter((key): key is string => !!key))];
}

export function bindingProblem(profile: ProfileId, action: Action, slot: BindingSlot, code: string, overrides: Bindings) {
  if (!/^(Key[A-Z]|Digit[0-9]|Numpad[0-9]|Arrow(Up|Down|Left|Right)|Space|Shift(Left|Right)|Bracket(Left|Right)|Comma|Period|Slash|Semicolon|Quote|Backslash|Minus|Equal|Backquote|Enter)$/.test(code)) {
    return "Choose a letter, number, arrow, Space, Shift, Enter or punctuation key.";
  }
  return conflict(profile, action, slot, code, overrides);
}
function conflict(profile: ProfileId, action: Action, slot: BindingSlot, code: string, overrides: Bindings) {
  for (const control of controlsFor(profile, true)) {
    const keys = control.action === action
      ? [bindingAt(profile, control, slot === 0 ? 1 : 0, overrides), ...control.keys.slice(2)]
      : keysFor(profile, control, overrides);
    if (keys.includes(code)) return `${keyLabel(code)} is already assigned to ${control.label.toLowerCase()}.`;
  }
  return "";
}
function save(next: Bindings) {
  bindings = next;
  try { localStorage.setItem(BINDINGS_KEY, JSON.stringify(next)); } catch { /* Preferences remain available in this session. */ }
  for (const listener of listeners) listener();
}
export function setBinding(profile: ProfileId, control: Control, slot: BindingSlot, code?: string) {
  if (control.fixed) return "This shortcut is fixed.";
  const overrides = getBindings();
  const current = bindingAt(profile, control, slot, overrides);
  const nextCode = code ?? control.keys[slot];
  if (nextCode && nextCode !== current) {
    const error = code ? bindingProblem(profile, control.action, slot, code, overrides) : conflict(profile, control.action, slot, nextCode, overrides);
    if (error) return error;
  }
  const slots = { ...overrides[profile]?.[control.action] };
  if (code && code !== control.keys[slot]) slots[slot] = code;
  else delete slots[slot];
  save({ ...overrides, [profile]: { ...overrides[profile], [control.action]: slots } });
  return "";
}
export const resetBindings = () => save({});
