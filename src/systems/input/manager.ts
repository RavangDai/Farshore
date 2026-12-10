import { controlsFor, getBindings, keyboardCode, keysFor, subscribeBindings } from "./bindings.ts";
import { type Action, type PadControl, type ProfileId } from "./profiles.ts";

export type Device = "keyboard" | "pointer" | "touch" | "gamepad";
export type InputEdge = "pressed" | "released" | "cancelled";
type Context = "play" | "pause" | "film" | "inactive";
export interface InputOptions {
  context: Context;
  lab?: boolean;
  sensitivity?: number;
  onAction?: (action: Action, edge: InputEdge) => void;
  onPhysicalPress?: (action: Action) => void;
  onInterrupt?: () => void;
  onPadConnection?: () => void;
  onTutorialKey?: (event: KeyboardEvent) => void;
}
type Held = { action: Action; device: Device };
type PadReading = Pick<Gamepad, "axes" | "buttons" | "mapping" | "id" | "index">;
const editor = "input,textarea,select,[contenteditable]:not([contenteditable='false']),[role='textbox']";
const interactive = `${editor},button,a[href],summary,[role='button'],[role='slider'],[role='tab'],[data-input-ui]`;
const modal = ".a-modal,dialog[open],[aria-modal='true']:not([data-input-pause])";
const padDirections = { up: [1, -1, 12], down: [1, 1, 13], left: [0, -1, 14], right: [0, 1, 15] } as const;

export function padDown(pad: PadReading, control: PadControl, sensitivity: number, held: boolean) {
  if (pad.mapping !== "standard") return false;
  if (control in padDirections) {
    const [axis, direction, button] = padDirections[control as keyof typeof padDirections];
    const threshold = 0.65 - sensitivity * 0.004;
    return !!pad.buttons[button]?.pressed || (pad.axes[axis] ?? 0) * direction >= threshold - (held ? 0.09 : 0);
  }
  return !!pad.buttons[Number(control.slice(1))]?.pressed;
}

export class InputManager {
  private sources = new Map<string, Held>();
  private counts = new Map<Action, number>();
  private listeners = new Set<() => void>();
  private options: InputOptions = { context: "inactive" };
  private codes = new Map<string, Action>();
  private padIndex: number | null = null;
  private padBlocked = true;
  private padUnfocused = false;
  private padFrame = 0;
  private device: Device = "keyboard";
  private layout: ReadonlyMap<string, string> = new Map();
  private padName = "";
  private blocked = false;
  private focusedUi = false;
  private foreground = true;
  fullscreen?: () => void;
  toggleControls?: () => void;

  readonly profile: ProfileId;

  constructor(profile: ProfileId) {
    this.profile = profile;
  }

  configure(options: InputOptions) {
    const previous = this.options;
    this.options = options;
    if (previous.lab !== options.lab) this.updateBindings();
    if (previous.context !== options.context) this.clear();
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  private publish() { for (const listener of this.listeners) listener(); }
  getDevice = () => this.device;
  getPadName = () => this.padName;
  getLayout = () => this.layout;
  isHeld = (action: Action) => this.counts.has(action);
  physicalHeld = (code: string) => this.sources.has(code);
  axis = (negative: Action, positive: Action) => Number(this.isHeld(positive)) - Number(this.isHeld(negative));

  private setDevice(device: Device) {
    if (device === this.device) return false;
    this.device = device;
    return true;
  }
  private updateBindings = () => {
    this.clear();
    this.codes.clear();
    for (const control of controlsFor(this.profile, this.options.lab)) {
      for (const code of keysFor(this.profile, control, getBindings())) this.codes.set(code, control.action);
    }
  };

  private permits(action: Action) {
    if (this.blocked || !this.foreground || this.options.context === "inactive") return false;
    if (action === "inspector") return !!this.options.lab;
    if (action === "fullscreen") return true;
    if (action === "pause") return this.options.context === "play" || this.options.context === "pause";
    return this.options.context === "play";
  }
  press(source: string, action: Action, device: Device) {
    if (!this.permits(action) || this.sources.has(source) || !controlsFor(this.profile, this.options.lab).some(control => control.action === action)) return;
    const count = this.counts.get(action) ?? 0;
    this.sources.set(source, { action, device });
    this.counts.set(action, count + 1);
    this.setDevice(device);
    this.publish();
    if (action === "fullscreen") { this.fullscreen?.(); return; }
    if (action === "toggleControls") { this.toggleControls?.(); return; }
    this.options.onPhysicalPress?.(action);
    if (!count) this.options.onAction?.(action, "pressed");
  }
  release(source: string, cancelled = false) {
    const held = this.sources.get(source);
    if (!held) return;
    this.sources.delete(source);
    const count = (this.counts.get(held.action) ?? 1) - 1;
    if (count) this.counts.set(held.action, count);
    else this.counts.delete(held.action);
    this.publish();
    if (!count) this.options.onAction?.(held.action, cancelled ? "cancelled" : "released");
  }
  clear = () => {
    this.padBlocked = true;
    if (!this.sources.size) return;
    const actions = [...this.counts.keys()];
    this.sources.clear();
    this.counts.clear();
    this.publish();
    for (const action of actions) this.options.onAction?.(action, "cancelled");
  };
  pointer(device: "pointer" | "touch") {
    if (this.foreground && !this.blocked && this.setDevice(device)) this.publish();
  }

  private onKey = (event: KeyboardEvent) => {
    // A Ctrl key may itself be bound (the open world's crouch); any other key held with Ctrl is a browser shortcut.
    const ctrlOnly = event.ctrlKey && (event.code === "ControlLeft" || event.code === "ControlRight");
    if (event.defaultPrevented || event.isComposing || (event.ctrlKey && !ctrlOnly) || event.metaKey || event.altKey || event.getModifierState?.("AltGraph")) return;
    const target = event.target instanceof Element ? event.target : null;
    const code = keyboardCode(event);
    const action = this.codes.get(code);
    if (this.blocked || document.querySelector(modal) || target?.closest(editor)) return;
    if (this.options.context === "film" && action !== "inspector" && action !== "fullscreen") {
      this.options.onTutorialKey?.(event);
      return;
    }
    if (!action || !this.permits(action)) return;
    if (target?.closest(interactive) && action !== "pause" && action !== "inspector" && action !== "fullscreen" && action !== "toggleControls") return;
    if (action === "swap" && code === "Tab" && event.shiftKey) return;
    event.preventDefault();
    if (!event.repeat) this.press(code, action, "keyboard");
  };
  private onKeyUp = (event: KeyboardEvent) => this.release(keyboardCode(event));
  private uiFocus = (element: Element | null) => {
    const focused = !!element?.closest(interactive);
    if (focused && !this.focusedUi) this.clear();
    this.focusedUi = focused;
  };
  private onFocusIn = (event: FocusEvent) => this.uiFocus(event.target instanceof Element ? event.target : null);
  private onFocusOut = (event: FocusEvent) => this.uiFocus(event.relatedTarget instanceof Element ? event.relatedTarget : null);
  private onPointer = (event: PointerEvent) => {
    if (this.options.context !== "play" || this.blocked) return;
    if (event.target instanceof Element && event.target.closest(interactive) && !event.target.closest(".fs-stage-canvas")) return;
    this.pointer(event.pointerType === "touch" ? "touch" : "pointer");
  };
  private syncModal = () => {
    const blocked = !!document.querySelector(modal);
    if (blocked && !this.blocked) this.clear();
    this.blocked = blocked;
  };
  private blur = () => {
    this.foreground = false;
    this.clear();
    this.options.onInterrupt?.();
  };
  private focus = () => { this.foreground = !document.hidden; };
  private visibility = () => { if (document.hidden) this.blur(); else this.focus(); };

  private refreshPads = () => {
    try {
      return Array.from(navigator.getGamepads?.() ?? []).filter((pad): pad is Gamepad => !!pad?.connected && pad.mapping === "standard");
    } catch { return []; }
  };
  private pollPads = () => {
    this.padFrame = 0;
    const pads = this.refreshPads();
    const pad = pads.find(item => item.index === this.padIndex) ?? pads[0];
    if ((pad?.index ?? null) !== this.padIndex) {
      if (this.padIndex !== null) {
        this.clear();
        this.padName = "";
        this.setDevice("keyboard");
      }
      this.padIndex = pad?.index ?? null;
      if (pad) {
        this.padName = pad.id;
        this.setDevice("gamepad");
        this.options.onPadConnection?.();
      }
      this.publish();
    }
    if (!pad) return;
    const sensitivity = this.options.sensitivity ?? 50;
    const onUi = document.activeElement?.matches(editor) || document.activeElement?.closest("[data-input-ui]");
    if (onUi && !this.padUnfocused) this.clear();
    this.padUnfocused = !!onUi;
    const eligible = !this.padUnfocused && this.foreground && !this.blocked;
    const controls = controlsFor(this.profile);
    if (eligible && this.padBlocked) {
      const neutral = controls.every(control => !control.pad || !padDown(pad, control.pad, sensitivity, false));
      if (neutral) this.padBlocked = false;
    }
    if (eligible && !this.padBlocked) {
      const padIndex = this.padIndex;
      for (const { pad: code, action } of controls) {
        if (!code) continue;
        const source = `pad:${code}`;
        const held = this.physicalHeld(source);
        const down = padDown(pad, code, sensitivity, held);
        if (down && !held) this.press(source, action, "gamepad");
        else if (!down && held) this.release(source);
        if (this.padBlocked || this.padIndex !== padIndex) break;
      }
    }
    this.padFrame = requestAnimationFrame(this.pollPads);
  };
  private onDisconnect = (event: GamepadEvent) => {
    if (event.gamepad.index !== this.padIndex) return;
    this.clear();
    this.padIndex = null;
    this.padName = "";
    this.setDevice("keyboard");
    this.publish();
  };
  private startPads = () => {
    if (!this.padFrame && this.refreshPads().length) this.padFrame = requestAnimationFrame(this.pollPads);
  };

  attach() {
    this.updateBindings();
    this.focus();
    this.syncModal();
    const stopBindings = subscribeBindings(this.updateBindings);
    const observer = new MutationObserver(records => {
      if (records.some(record => record.type === "attributes" || [...record.addedNodes, ...record.removedNodes]
        .some(node => node instanceof Element && (node.matches(modal) || node.querySelector(modal))))) this.syncModal();
    });
    // Dialogs are mounted inside the app or in a portal. Ignore stylistic changes.
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-modal", "open"] });
    window.addEventListener("keydown", this.onKey);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.blur);
    window.addEventListener("focus", this.focus);
    window.addEventListener("gamepadconnected", this.startPads);
    window.addEventListener("gamepaddisconnected", this.onDisconnect);
    document.addEventListener("visibilitychange", this.visibility);
    document.addEventListener("focusin", this.onFocusIn);
    document.addEventListener("focusout", this.onFocusOut);
    document.addEventListener("pointerdown", this.onPointer);
    this.startPads();
    const keyboard = (navigator as Navigator & { keyboard?: { getLayoutMap?: () => Promise<ReadonlyMap<string, string>> } }).keyboard;
    let live = true;
    void keyboard?.getLayoutMap?.().then(layout => { if (live) { this.layout = layout; this.publish(); } }).catch(() => {});
    return () => {
      live = false;
      observer.disconnect();
      stopBindings();
      window.removeEventListener("keydown", this.onKey);
      window.removeEventListener("keyup", this.onKeyUp);
      window.removeEventListener("blur", this.blur);
      window.removeEventListener("focus", this.focus);
      window.removeEventListener("gamepadconnected", this.startPads);
      window.removeEventListener("gamepaddisconnected", this.onDisconnect);
      document.removeEventListener("visibilitychange", this.visibility);
      document.removeEventListener("focusin", this.onFocusIn);
      document.removeEventListener("focusout", this.onFocusOut);
      document.removeEventListener("pointerdown", this.onPointer);
      cancelAnimationFrame(this.padFrame);
      this.padFrame = 0;
      this.options = { context: "inactive" };
      this.clear();
    };
  }
}
