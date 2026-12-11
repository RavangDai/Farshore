// WorldInputAdapter: the shared InputManager (profile "open-world", with the
// player's own key bindings from Settings) plus what a third-person game adds:
// mouse look under pointer lock, the wheel for zoom, and analog sticks.
//
// Escape is predictable. While the pointer is locked the browser keeps the
// Escape key for itself and only releases the lock, so a lost lock during play
// opens the pause menu; with the pointer free, Escape (or the gamepad's Start)
// toggles pause through the InputManager. Either way one press = paused.

import { InputManager, type InputEdge } from "../../../systems/input/manager.ts";
import type { Action, ProfileId } from "../../../systems/input/profiles.ts";

export type WorldInputHandlers = {
  onAction: (action: Action) => void;
  /** The pointer lock was lost while playing (Escape, a click outside, alt-tab). */
  onLockLost: () => void;
  onLockChange: (locked: boolean) => void;
  /** Keys during the opening film (skip). */
  onFilmKey?: (event: KeyboardEvent) => void;
};

export type LookPreferences = { sensitivity: number; invertY: boolean };

const STICK_DEAD = 0.18;

export class WorldInput {
  readonly manager: InputManager;
  readonly profile: ProfileId;
  /** The campaign: with the pointer locked, the left button strikes and the right holds the shield. */
  private mouseCombat: boolean;
  private mouseBlock = false;
  private canvas: HTMLCanvasElement;
  private handlers: WorldInputHandlers;
  private detach: (() => void) | null = null;
  private lookX = 0;
  private lookY = 0;
  private wheel = 0;
  private dragging: number | null = null;
  private lastX = 0;
  private lastY = 0;
  locked = false;
  playing = false;
  prefs: LookPreferences = { sensitivity: 1, invertY: false };
  /** Analog movement from a stick this frame (0 when none). */
  readonly stick = { x: 0, y: 0, magnitude: 0 };
  private lockRequested = 0;

  constructor(canvas: HTMLCanvasElement, handlers: WorldInputHandlers, profile: ProfileId = "open-world") {
    this.canvas = canvas;
    this.handlers = handlers;
    this.profile = profile;
    this.manager = new InputManager(profile);
    this.mouseCombat = profile === "odyssey";
  }

  attach() {
    const stopManager = this.manager.attach();
    this.setContext("inactive");
    const c = this.canvas;
    const onMove = (e: PointerEvent) => {
      if (!this.playing) return;
      if (this.locked) {
        // Some browsers report a huge first delta after locking; ignore spikes.
        if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
        this.lookX += e.movementX;
        this.lookY += e.movementY;
      } else if (this.dragging === e.pointerId) {
        this.lookX += e.clientX - this.lastX;
        this.lookY += e.clientY - this.lastY;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
      }
    };
    // Mouse buttons fire one mousedown each, also while another is held (pointer events would not).
    const onMouseDown = (e: MouseEvent) => {
      if (!this.mouseCombat || !this.playing || !this.locked) return;
      if (e.button === 0) this.handlers.onAction("attack");
      else if (e.button === 2) this.mouseBlock = true;
    };
    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 2) this.mouseBlock = false;
    };
    const onDown = (e: PointerEvent) => {
      if (!this.playing) return;
      if (this.mouseCombat && this.locked && e.pointerType === "mouse") return;
      if (e.pointerType === "mouse" && e.button === 0 && !this.locked) {
        this.requestLock();
        return;
      }
      // Touch or a held right button: drag to look.
      if (e.pointerType !== "mouse" || e.button === 2) {
        this.dragging = e.pointerId;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        c.setPointerCapture(e.pointerId);
      }
    };
    const onUp = (e: PointerEvent) => {
      if (this.dragging === e.pointerId) this.dragging = null;
    };
    const onWheel = (e: WheelEvent) => {
      if (!this.playing) return;
      e.preventDefault();
      this.wheel += Math.sign(e.deltaY);
    };
    const onContext = (e: Event) => e.preventDefault();
    const onLock = () => {
      const locked = document.pointerLockElement === c;
      const was = this.locked;
      this.locked = locked;
      this.handlers.onLockChange(locked);
      if (was && !locked && this.playing) this.handlers.onLockLost();
    };
    const onLockError = () => {
      this.locked = false;
      this.handlers.onLockChange(false);
    };
    c.addEventListener("pointermove", onMove);
    c.addEventListener("pointerdown", onDown);
    c.addEventListener("mousedown", onMouseDown);
    window.addEventListener("mouseup", onMouseUp);
    c.addEventListener("pointerup", onUp);
    c.addEventListener("pointercancel", onUp);
    c.addEventListener("wheel", onWheel, { passive: false });
    c.addEventListener("contextmenu", onContext);
    document.addEventListener("pointerlockchange", onLock);
    document.addEventListener("pointerlockerror", onLockError);
    this.detach = () => {
      stopManager();
      c.removeEventListener("pointermove", onMove);
      c.removeEventListener("pointerdown", onDown);
      c.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("mouseup", onMouseUp);
      c.removeEventListener("pointerup", onUp);
      c.removeEventListener("pointercancel", onUp);
      c.removeEventListener("wheel", onWheel);
      c.removeEventListener("contextmenu", onContext);
      document.removeEventListener("pointerlockchange", onLock);
      document.removeEventListener("pointerlockerror", onLockError);
      if (document.pointerLockElement === c) document.exitPointerLock();
    };
  }

  /** "play" takes movement and look; "pause" only listens for the resume key; "film" hands keys to the opening (skip); "inactive" ignores everything. */
  setContext(context: "play" | "pause" | "film" | "inactive") {
    this.playing = context === "play";
    this.manager.configure({
      context,
      onTutorialKey: (event: KeyboardEvent) => this.handlers.onFilmKey?.(event),
      onAction: (action: Action, edge: InputEdge) => {
        if (edge === "pressed") this.handlers.onAction(action);
      },
      onInterrupt: () => {
        if (this.playing) this.handlers.onLockLost();
      },
    });
    if (!this.playing) {
      this.mouseBlock = false;
      this.dragging = null;
      this.lookX = this.lookY = this.wheel = 0;
    }
  }

  /** Ask for pointer lock (needs a user gesture; a refusal leaves drag-to-look). */
  requestLock() {
    const now = performance.now();
    if (this.locked || now - this.lockRequested < 300) return;
    this.lockRequested = now;
    try {
      const p = this.canvas.requestPointerLock({ unadjustedMovement: true }) as unknown as Promise<void> | undefined;
      p?.catch?.(() => {
        // Unadjusted movement is not supported everywhere; try plain lock.
        const q = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
        q?.catch?.(() => undefined);
      });
    } catch {
      /* No pointer lock: drag to look still works. */
    }
  }

  releaseLock() {
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
  }

  /** Movement intent in camera space: x right, y forward; magnitude 0-1. */
  move(out: { x: number; y: number; magnitude: number }) {
    this.pollStick();
    if (this.stick.magnitude > 0) {
      out.x = this.stick.x;
      out.y = this.stick.y;
      out.magnitude = this.stick.magnitude;
      return out;
    }
    const m = this.manager;
    const x = m.axis("left", "right");
    const y = m.axis("down", "up");
    const len = Math.hypot(x, y);
    out.x = len > 0 ? x / len : 0;
    out.y = len > 0 ? y / len : 0;
    out.magnitude = len > 0 ? 1 : 0;
    return out;
  }

  held(action: Action) {
    if (action === "block" && this.mouseBlock && this.locked) return true;
    return this.manager.isHeld(action);
  }

  /** Look delta in radians since the last call (mouse, touch drag, right stick). */
  takeLook(dt: number, out: { yaw: number; pitch: number }) {
    const k = 0.0022 * this.prefs.sensitivity;
    out.yaw = this.lookX * k;
    out.pitch = this.lookY * k * (this.prefs.invertY ? -1 : 1);
    this.lookX = this.lookY = 0;
    const pad = this.pad();
    if (pad) {
      const rx = pad.axes[2] ?? 0;
      const ry = pad.axes[3] ?? 0;
      const curve = (v: number) => (Math.abs(v) < STICK_DEAD ? 0 : Math.sign(v) * ((Math.abs(v) - STICK_DEAD) / (1 - STICK_DEAD)) ** 2);
      out.yaw += curve(rx) * 3.2 * this.prefs.sensitivity * dt;
      out.pitch += curve(ry) * 2.2 * this.prefs.sensitivity * dt * (this.prefs.invertY ? -1 : 1);
    }
    return out;
  }

  takeWheel() {
    const w = this.wheel;
    this.wheel = 0;
    return w;
  }

  private pad() {
    if (!this.playing) return null;
    try {
      for (const p of navigator.getGamepads?.() ?? []) if (p?.connected && p.mapping === "standard") return p;
    } catch {
      /* Gamepads unavailable. */
    }
    return null;
  }

  private pollStick() {
    const pad = this.pad();
    this.stick.x = this.stick.y = this.stick.magnitude = 0;
    if (!pad) return;
    const x = pad.axes[0] ?? 0;
    const y = -(pad.axes[1] ?? 0);
    const len = Math.hypot(x, y);
    if (len < STICK_DEAD) return;
    const m = Math.min(1, (len - STICK_DEAD) / (1 - STICK_DEAD));
    this.stick.x = x / len;
    this.stick.y = y / len;
    this.stick.magnitude = m;
  }

  dispose() {
    this.detach?.();
    this.detach = null;
  }
}
