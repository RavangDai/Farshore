// The openings: each region's arrival film.
//
// The Forgotten Shore: a camera flight in from the sea over the island, down
// to the beach where the hero lies beside the wreck; he gets up as the camera
// settles behind him and play begins. The Harbor of Ithaca: in over the
// moored ships and the mole, up the town's terraces to the temple, and back
// down to the traveller standing on the quay. Skippable at any moment (Esc, Enter, Space or the Skip button),
// and replayable from the pause menu. With reduced motion the camera does not
// fly: it holds behind the hero while the title fades in and out.

import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TargetCamera } from "@babylonjs/core/Cameras/targetCamera";

type Key = { t: number; pos: Vector3; target: Vector3 };

const ease = (x: number) => x * x * (3 - 2 * x);

export type FilmFrame = { title: boolean; line: string | null; done: boolean };

export type FilmKind = "shore" | "harbor";

export class OpeningFilm {
  readonly duration: number;
  /** When the hero starts getting up (seconds into the film). */
  readonly riseAt: number;
  private keys: Key[];
  private camera: TargetCamera;
  private reduced: boolean;
  private _p = new Vector3();
  private _t = new Vector3();
  t = 0;

  /**
   * `hero` is where he lies (feet), `rest` the third-person camera position and
   * target play begins from.
   */
  private text: string;

  constructor(camera: TargetCamera, hero: Vector3, rest: { pos: Vector3; target: Vector3 }, reduced: boolean, kind: FilmKind = "shore", line = "Washed ashore, far from home.") {
    this.camera = camera;
    this.reduced = reduced;
    this.text = line;
    const chest = hero.add(new Vector3(0, 0.5, 0));
    if (reduced) {
      this.duration = 4.5;
      this.riseAt = 1.2;
      this.keys = [
        { t: 0, pos: rest.pos.clone(), target: rest.target.clone() },
        { t: this.duration, pos: rest.pos.clone(), target: rest.target.clone() },
      ];
      return;
    }
    if (kind === "harbor") {
      this.duration = 13;
      // He is already standing: nothing to wait for.
      this.riseAt = 0;
      this.keys = [
        // Out past the mole's light, low over the swell.
        { t: 0, pos: new Vector3(hero.x - 34, 9, hero.z - 70), target: new Vector3(hero.x - 4, 4, hero.z + 10) },
        // Over the moored ships toward the quay and the grand stair.
        { t: 4.2, pos: new Vector3(hero.x + 6, 14, hero.z - 30), target: new Vector3(-6, 6, -60) },
        // Up over the agora: the town on its terraces, the temple on the height.
        { t: 7.6, pos: new Vector3(-12, 26, -78), target: new Vector3(5, 22, 30) },
        // Down to the traveller on the mole.
        { t: 10.6, pos: new Vector3(hero.x + 3, hero.y + 3.2, hero.z - 5), target: chest.add(new Vector3(0, 0.9, 0)) },
        { t: this.duration, pos: rest.pos.clone(), target: rest.target.clone() },
      ];
      return;
    }
    this.duration = 14;
    this.riseAt = 9.6;
    // Out at sea, low over the water, the island ahead; then over the surf to the beach.
    const seaward = new Vector3(hero.x + 70, 34, hero.z - 120);
    this.keys = [
      { t: 0, pos: seaward, target: new Vector3(10, 10, 10) },
      { t: 4.8, pos: new Vector3(hero.x + 36, 17, hero.z - 62), target: new Vector3(0, 7, -20) },
      { t: 8.2, pos: new Vector3(hero.x + 7, 4.2, hero.z - 12), target: chest.add(new Vector3(0, 0.3, 0)) },
      { t: 10.6, pos: new Vector3(hero.x + 2.6, chest.y + 1.1, hero.z - 2.2), target: chest },
      { t: this.duration, pos: rest.pos.clone(), target: rest.target.clone() },
    ];
  }

  /** Advance and place the camera. */
  update(dt: number): FilmFrame {
    this.t = Math.min(this.duration, this.t + dt);
    const keys = this.keys;
    let i = 0;
    while (i < keys.length - 2 && this.t > keys[i + 1].t) i++;
    const a = keys[i], b = keys[i + 1];
    const k = ease(Math.min(1, Math.max(0, (this.t - a.t) / Math.max(1e-3, b.t - a.t))));
    Vector3.LerpToRef(a.pos, b.pos, k, this._p);
    Vector3.LerpToRef(a.target, b.target, k, this._t);
    this.camera.position.copyFrom(this._p);
    this.camera.setTarget(this._t);
    const title = this.reduced ? this.t > 0.4 && this.t < 3.8 : this.t > 1.2 && this.t < 7.6;
    const line = this.reduced ? (this.t > 1 && this.t < 3.8 ? this.text : null) : this.t > 3 && this.t < 7.6 ? this.text : null;
    return { title, line, done: this.t >= this.duration };
  }
}
