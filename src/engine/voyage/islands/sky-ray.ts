// Saevra, the Sky-Ray: a vast eagle ray that flies the storm over the Gale
// Reaches, 52 m across the wings. Its body and hide, and the beat that runs
// down its wings; whoever draws it flies it (round the island on the crossing,
// over the channel in the trial).

import type { Scene } from "@babylonjs/core/scene";
import { paintedTexture } from "../../world/environment/world-materials.ts";
import { Geo } from "../../ships/geo.ts";
import { writeVertices } from "../../ships/write-vertices.ts";
import { meshFrom, plain } from "./kit.ts";
import { horn } from "./shapes.ts";

/** Its mesh (nose to +z, belly down), `flap` for a moment of the beat, and everything to dispose. */
export function skyRayBody(scene: Scene) {
  const span = 52, chord = 22, cols = 28, rows = 8;
  // A rounded snout on a convex leading edge sweeping back to pointed tips; the trailing edge hollow.
  const lead = (u: number) => chord * 0.42 - Math.pow(Math.abs(u), 1.5) * chord * 0.55 + chord * 0.1 * Math.exp(-((u / 0.12) ** 2));
  const width = (u: number) => chord * 0.95 * Math.max(0.015, Math.pow(1 - Math.pow(Math.abs(u), 0.7), 1.15));
  // The body's hump along the middle; the wings thin.
  const thick = (u: number, v: number) => 1.9 * Math.pow(Math.max(0, 1 - Math.abs(u) * 2.4), 1.5) * Math.pow(Math.sin(Math.PI * v), 0.7) + 0.1 * (1 - Math.abs(u));
  const geo = new Geo();
  const rest: number[] = [];
  const put = (x: number, y: number, z: number, u: number, v: number) => {
    geo.vertex(x, y, z, u, v);
    rest.push(x, y, z);
  };
  // Its back, then its belly: each takes its half of the painting.
  for (const under of [false, true])
    for (let i = 0; i <= rows; i++)
      for (let j = 0; j <= cols; j++) {
        const u = (j / cols) * 2 - 1, v = i / rows;
        put((u * span) / 2, under ? -0.45 * thick(u, v) - 0.06 : thick(u, v), lead(u) - v * width(u), j / cols, (under ? 0.5 : 0) + v * 0.5);
      }
  const sheet = (rows + 1) * (cols + 1);
  for (const [from, under] of [[0, false], [sheet, true]] as const)
    for (let i = 0; i < rows; i++)
      for (let j = 0; j < cols; j++) {
        const a = from + i * (cols + 1) + j, bb = a + 1, c = a + cols + 2, d = a + cols + 1;
        if (under) geo.quad(a, d, c, bb);
        else geo.quad(a, bb, c, d);
      }
  const wingVerts = geo.count;
  // The head's two lobes and the long whip of a tail.
  const snout = lead(0);
  for (const s of [-1, 1]) horn(geo, [[s * 1.2, 0, snout - 1], [s * 1.9, -0.3, snout + 0.9], [s * 1.45, -0.6, snout + 2]], 0.5, 0.14, 6);
  const tail = snout - width(0) + 1;
  horn(geo, [[0, 0.3, tail], [0, 0.35, tail - chord * 0.55], [0, 0.9, tail - chord * 1.25], [0, 2.3, tail - chord * 1.85]], 0.75, 0.07, 6);
  for (let i = wingVerts * 3; i < geo.positions.length; i++) rest.push(geo.positions[i]);

  const painting = paintedTexture("skyray-hide", scene, 512, 512, (ctx, w, h) => {
    const half = h / 2;
    const fleck = (i: number, k: number) => (((i * 374761393 + k * 668265263) >>> 0) % 1000) / 1000;
    // The back: dark slate, flecked with pale spots.
    ctx.fillStyle = "#34495b";
    ctx.fillRect(0, 0, w, half);
    for (let i = 0; i < 220; i++) {
      ctx.fillStyle = `rgba(196,220,232,${0.35 + 0.45 * fleck(i, 3)})`;
      ctx.beginPath();
      ctx.arc(fleck(i, 1) * w, fleck(i, 2) * half, 1.5 + fleck(i, 4) * 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    // The belly: pale, darkening to the wing tips and along the trailing edge.
    ctx.fillStyle = "#9db2c2";
    ctx.fillRect(0, half, w, half);
    for (const [x0, x1] of [[0, w * 0.3], [w, w * 0.7]]) {
      const g = ctx.createLinearGradient(x0, 0, x1, 0);
      g.addColorStop(0, "rgba(34,50,66,1)");
      g.addColorStop(1, "rgba(34,50,66,0)");
      ctx.fillStyle = g;
      ctx.fillRect(Math.min(x0, x1), half, Math.abs(x1 - x0), half);
    }
    const rim = ctx.createLinearGradient(0, h - half * 0.22, 0, h);
    rim.addColorStop(0, "rgba(40,58,74,0)");
    rim.addColorStop(1, "rgba(40,58,74,0.85)");
    ctx.fillStyle = rim;
    ctx.fillRect(0, h - half * 0.22, w, half * 0.22);
    // Five gill slits a side and the mouth.
    ctx.strokeStyle = "rgba(30,44,58,0.85)";
    ctx.lineCap = "round";
    ctx.lineWidth = 3;
    for (const s of [-1, 1])
      for (let k = 0; k < 5; k++) {
        const y = half + half * (0.2 + k * 0.075), x = w / 2 + s * w * (0.05 + k * 0.004);
        ctx.beginPath();
        ctx.moveTo(x - s * w * 0.016, y - 3);
        ctx.quadraticCurveTo(x, y + 3, x + s * w * 0.016, y - 1);
        ctx.stroke();
      }
    ctx.beginPath();
    ctx.moveTo(w * 0.465, half + half * 0.12);
    ctx.quadraticCurveTo(w / 2, half + half * 0.15, w * 0.535, half + half * 0.12);
    ctx.stroke();
  });
  const skin = plain("skyray-skin", scene, "#ffffff", 0.55);
  skin.albedoTexture = painting;
  skin.backFaceCulling = false;
  skin.twoSidedLighting = true;
  geo.computeNormals();
  const mesh = meshFrom(geo, "skyray", scene, skin, null, false, true);
  mesh.alwaysSelectAsActiveMesh = true;
  const pos = new Float32Array(rest);
  /** The wings at `t`: the beat runs out from the body, the tips drawing in as they rise. Returns the beat, -1 to 1. */
  const flap = (t: number) => {
    const beat = Math.sin(t * 1.25);
    for (let v = 0; v < wingVerts; v++) {
      const x = rest[v * 3], au = Math.abs(x) / (span / 2);
      pos[v * 3 + 1] = rest[v * 3 + 1] + Math.pow(au, 1.5) * 8 * Math.sin(t * 1.25 - au * 1.1);
      pos[v * 3] = rest[v * 3] * (1 - 0.05 * Math.pow(au, 2) * (1 + beat));
    }
    writeVertices(mesh, "position", pos);
    return beat;
  };
  return { mesh, skin, painting, flap };
}
