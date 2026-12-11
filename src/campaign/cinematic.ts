// The cinematic director: films played in the game's own scene.
//
// A film is data: camera shots (keyed positions and targets, in world space
// or riding a moving thing such as a ship), timed lines (subtitles), timed
// cues (an animation, a sound, a light), and fades. While one plays, input is
// in its film context (keys skip; the hero does not move), the HUD hides
// behind a letterbox, the score ducks under dialogue, and the director holds
// the camera. At the end it blends back into the third-person camera, so
// play resumes where the film left the hero. Skipping runs every cue marked
// `essential` (the cues that change the world: a man placed, a ship removed),
// then ends the film the same way, so a skip lands on the same playable
// state as watching it through.

import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TargetCamera } from "@babylonjs/core/Cameras/targetCamera";

export type Vec3 = readonly [number, number, number];

export type ShotKey = { t: number; pos: Vec3; target: Vec3; fov?: number };

export type Shot = {
  from: number;
  to: number;
  keys: readonly ShotKey[];
  /** Keys are in this frame (a moving ship): local x, y, z and yaw. */
  frame?: () => { x: number; y: number; z: number; yaw: number };
  /** Hand-held: a little drift and sway (none in reduced motion). */
  handheld?: number;
};

export type FilmLine = { at: number; until: number; speaker: string | null; text: string };
export type FilmCue = { at: number; run: () => void; essential?: boolean };
export type FilmFade = { at: number; to: number; seconds: number };

export type FilmDef = {
  id: string;
  seconds: number;
  shots: readonly Shot[];
  lines?: readonly FilmLine[];
  cues?: readonly FilmCue[];
  fades?: readonly FilmFade[];
  /** Seconds at the end spent blending into the third-person camera (0: cut). */
  blendOut?: number;
  /** The film cannot be skipped before this time (the first second, to avoid a stray key). */
  skippableAfter?: number;
  /** Interactive films (the helm) hold here until `release()` is called. */
  holdAt?: number;
  /** Where the fade starts (1: from black). Left out: wherever the last film left it. */
  startFade?: number;
};

export type FilmHost = {
  camera: TargetCamera;
  reducedMotion: boolean;
  /** The third-person camera's pose for the blend out (it updates the camera; the director reads it back). */
  followPose: (dt: number) => void;
  setFade: (v: number) => void;
  setLine: (line: FilmLine | null) => void;
  setCinematic: (on: boolean, skippable: boolean) => void;
  /** Shake allowed (the player's setting). */
  shake: boolean;
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => t * t * (3 - 2 * t);

export class CinematicDirector {
  private host: FilmHost;
  private film: FilmDef | null = null;
  private onEnd: ((skipped: boolean) => void) | null = null;
  private t = 0;
  private fired = new Set<FilmCue>();
  private firedFades = new Set<FilmFade>();
  private line: FilmLine | null = null;
  private fade = 0;
  private fadeFrom = 0;
  private fadeTo = 0;
  private fadeAt = 0;
  private fadeSeconds = 0;
  private held = false;
  private released = false;
  private baseFov = 0.8;
  private shakeAmount = 0;
  private shakeUntil = 0;
  private readonly pos = new Vector3();
  private readonly target = new Vector3();
  private readonly followPos = new Vector3();
  private readonly followTarget = new Vector3();
  /** Ids of films played to the end or skipped (tests). */
  readonly history: { id: string; skipped: boolean }[] = [];

  constructor(host: FilmHost) {
    this.host = host;
  }

  get playing() {
    return !!this.film;
  }

  get id() {
    return this.film?.id ?? null;
  }

  get time() {
    return this.t;
  }

  play(film: FilmDef, onEnd: (skipped: boolean) => void) {
    if (this.film) this.finish(true);
    this.film = film;
    this.onEnd = onEnd;
    this.t = 0;
    this.fired.clear();
    this.firedFades.clear();
    if (film.startFade !== undefined) this.fade = film.startFade;
    this.fadeFrom = this.fadeTo = this.fade;
    this.fadeAt = 0;
    this.fadeSeconds = 0.001;
    this.line = null;
    this.held = false;
    this.released = false;
    this.baseFov = this.host.camera.fov;
    this.host.setCinematic(true, false);
    this.host.setLine(null);
  }

  /** An interactive hold (the helm) is over: the film carries on. */
  release() {
    this.released = true;
    this.held = false;
  }

  get holding() {
    return this.held;
  }

  /** A jolt (the hull striking rock). Not in reduced motion. */
  shake(amount: number, seconds: number) {
    if (this.host.reducedMotion || !this.host.shake) return;
    this.shakeAmount = amount;
    this.shakeUntil = this.t + seconds;
  }

  /** The fade now (0 clear, 1 black). */
  get fadeLevel() {
    return this.fade;
  }

  /** Fade toward `to` (0 clear, 1 black) over `seconds`, from where it is now. */
  fadeTo_(to: number, seconds: number) {
    this.fadeFrom = this.fade;
    this.fadeTo = to;
    this.fadeAt = this.t;
    this.fadeSeconds = Math.max(0.001, seconds);
  }

  skip() {
    const f = this.film;
    if (!f || this.t < (f.skippableAfter ?? 0.6)) return false;
    this.finish(true);
    return true;
  }

  private finish(skipped: boolean) {
    const f = this.film;
    if (!f) return;
    if (skipped) for (const c of f.cues ?? []) if (c.essential && !this.fired.has(c)) c.run();
    this.film = null;
    this.host.camera.fov = this.baseFov;
    this.host.setLine(null);
    this.host.setCinematic(false, false);
    this.history.push({ id: f.id, skipped });
    const end = this.onEnd;
    this.onEnd = null;
    end?.(skipped);
  }

  /** Sample the shot at time t into pos and target. */
  private sample(shot: Shot, t: number) {
    const keys = shot.keys;
    let i = 0;
    while (i < keys.length - 2 && keys[i + 1].t <= t) i++;
    const a = keys[i];
    const b = keys[Math.min(i + 1, keys.length - 1)];
    const k = b.t > a.t ? smooth(Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t)))) : 0;
    this.pos.set(lerp(a.pos[0], b.pos[0], k), lerp(a.pos[1], b.pos[1], k), lerp(a.pos[2], b.pos[2], k));
    this.target.set(lerp(a.target[0], b.target[0], k), lerp(a.target[1], b.target[1], k), lerp(a.target[2], b.target[2], k));
    const fov = a.fov !== undefined || b.fov !== undefined ? lerp(a.fov ?? this.baseFov, b.fov ?? this.baseFov, k) : this.baseFov;
    if (shot.frame) {
      const f = shot.frame();
      const c = Math.cos(f.yaw), s = Math.sin(f.yaw);
      // Babylon yaw: local +z turns toward world +x.
      const px = this.pos.x * c + this.pos.z * s, pz = -this.pos.x * s + this.pos.z * c;
      const tx = this.target.x * c + this.target.z * s, tz = -this.target.x * s + this.target.z * c;
      this.pos.set(f.x + px, f.y + this.pos.y, f.z + pz);
      this.target.set(f.x + tx, f.y + this.target.y, f.z + tz);
    }
    return fov;
  }

  /** Each frame: true while the director holds the camera. */
  update(dt: number) {
    const f = this.film;
    if (!f) return false;
    const h = this.host;
    if (!this.held) this.t += dt;
    if (f.holdAt !== undefined && !this.released && this.t >= f.holdAt) {
      this.t = f.holdAt;
      this.held = true;
    }
    const t = this.t;
    for (const c of f.cues ?? []) {
      if (!this.fired.has(c) && t >= c.at) {
        this.fired.add(c);
        c.run();
      }
    }
    for (const fd of f.fades ?? []) {
      if (fd.at <= t && !this.firedFades.has(fd)) {
        this.firedFades.add(fd);
        this.fadeTo_(fd.to, fd.seconds);
      }
    }
    const fk = Math.min(1, (t - this.fadeAt) / this.fadeSeconds);
    this.fade = lerp(this.fadeFrom, this.fadeTo, Number.isFinite(fk) ? fk : 1);
    h.setFade(this.fade);
    const line = (f.lines ?? []).find(l => t >= l.at && t < l.until) ?? null;
    if (line !== this.line) {
      this.line = line;
      h.setLine(line);
    }
    h.setCinematic(true, t >= (f.skippableAfter ?? 0.6));
    // The camera.
    const shot = f.shots.find(s => t >= s.from && t < s.to) ?? f.shots[f.shots.length - 1];
    if (shot) {
      const local = h.reducedMotion ? (shot.from + shot.to) / 2 - shot.from : t - shot.from;
      const fov = this.sample(shot, Math.min(local, shot.to - shot.from));
      if (shot.handheld && !h.reducedMotion) {
        const a = shot.handheld;
        this.pos.x += Math.sin(t * 1.3) * 0.06 * a;
        this.pos.y += Math.sin(t * 1.9 + 1) * 0.04 * a;
        this.target.x += Math.sin(t * 0.9 + 2) * 0.08 * a;
      }
      if (t < this.shakeUntil) {
        const k = (this.shakeUntil - t) * this.shakeAmount;
        this.pos.x += (Math.random() - 0.5) * k;
        this.pos.y += (Math.random() - 0.5) * k;
        this.target.y += (Math.random() - 0.5) * k * 0.6;
      }
      const blend = f.blendOut ?? 0;
      if (blend > 0 && t > f.seconds - blend) {
        h.followPose(dt);
        this.followPos.copyFrom(h.camera.position);
        this.followTarget.copyFrom(h.camera.getTarget());
        const k = smooth(Math.min(1, (t - (f.seconds - blend)) / blend));
        Vector3.LerpToRef(this.pos, this.followPos, k, this.pos);
        Vector3.LerpToRef(this.target, this.followTarget, k, this.target);
      }
      h.camera.position.copyFrom(this.pos);
      h.camera.setTarget(this.target);
      h.camera.fov = fov;
    }
    if (t >= f.seconds) this.finish(false);
    return true;
  }

  dispose() {
    this.film = null;
    this.onEnd = null;
  }
}
