// Navigation for the townspeople: a Recast navigation mesh baked at load time
// from the region's own geometry (the terrain above the tide and the
// builder's collision shapes), and a Detour crowd that steers every walker
// around the others and around the player (a proxy agent that follows him).
//
// Nothing is precomputed or downloaded: the WebAssembly is embedded in the
// package, and the bake runs once behind the loading screen (its time is
// measured and reported). Walkers ask for paths to named spots; the crowd
// does local avoidance, and the NPC brain watches for walkers that stop
// making progress (recovery).

import { init as initRecast, Crowd, NavMeshQuery, importNavMesh, exportNavMesh, getNavMeshPositionsAndIndices, type NavMesh, type CrowdAgent } from "recast-navigation";
import { generateSoloNavMesh } from "recast-navigation/generators";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { ColliderPart } from "../../engine/world/physics/physics-manager.ts";
import type { TerrainField } from "../../engine/world/environment/terrain-field.ts";

export type NavBounds = { x0: number; x1: number; z0: number; z1: number };

export type NavGeometry = { positions: Float32Array; indices: Uint32Array };

export type NavReport = { ms: number; triangles: number; polygons: number; ok: boolean; error?: string; source?: "cache" | "worker" | "main" };

/** Agent dimensions shared by everybody (metres). */
export const AGENT = { radius: 0.32, height: 1.8, climb: 0.4, slope: 42 } as const;

/**
 * Triangles for the bake: the terrain on a regular grid inside the bounds
 * (only where it stands above the water), and every collider part (boxes as
 * oriented boxes, cylinders as octagonal prisms). Pure: tests call it.
 */
export function navGeometry(field: Pick<TerrainField, "heightAt">, parts: readonly ColliderPart[], bounds: NavBounds, step = 1, minHeight = 0.15): NavGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  const nx = Math.ceil((bounds.x1 - bounds.x0) / step) + 1;
  const nz = Math.ceil((bounds.z1 - bounds.z0) / step) + 1;
  const heights = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const x = bounds.x0 + i * step, z = bounds.z0 + j * step;
      const h = field.heightAt(x, z);
      heights[j * nx + i] = h;
      pos.push(x, h, z);
    }
  }
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
      // Keep a cell only if all of it is dry ground.
      if (Math.min(heights[a], heights[b], heights[c], heights[d]) < minHeight) continue;
      // Recast wants counter-clockwise from above (y up): a, c, b / b, c, d.
      idx.push(a, c, b, b, c, d);
    }
  }
  const m = new Matrix();
  const q = new Quaternion();
  const v = new Vector3();
  const corner = new Vector3();
  for (const part of parts) {
    const base = pos.length / 3;
    if (part.kind === "box") {
      Quaternion.RotationYawPitchRollToRef(part.yaw ?? 0, part.pitch ?? 0, part.roll ?? 0, q);
      Matrix.ComposeToRef(Vector3.One(), q, part.centre, m);
      const h = part.size.scale(0.5);
      for (const [sx, sy, sz] of [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1], [-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1]]) {
        corner.set(sx * h.x, sy * h.y, sz * h.z);
        Vector3.TransformCoordinatesToRef(corner, m, v);
        pos.push(v.x, v.y, v.z);
      }
      // Faces wound counter-clockwise seen from outside.
      const faces = [
        [4, 7, 6, 5], // top
        [0, 1, 2, 3], // bottom
        [0, 4, 5, 1], // -z
        [3, 2, 6, 7], // +z
        [0, 3, 7, 4], // -x
        [1, 5, 6, 2], // +x
      ];
      for (const [a, b, c, d] of faces) idx.push(base + a, base + b, base + c, base + a, base + c, base + d);
    } else {
      const n = 8;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2;
        pos.push(part.base.x + Math.cos(a) * part.radius, part.base.y, part.base.z + Math.sin(a) * part.radius);
        pos.push(part.base.x + Math.cos(a) * part.radius, part.base.y + part.height, part.base.z + Math.sin(a) * part.radius);
      }
      for (let k = 0; k < n; k++) {
        const a0 = base + k * 2, a1 = a0 + 1, b0 = base + ((k + 1) % n) * 2, b1 = b0 + 1;
        idx.push(a0, b0, b1, a0, b1, a1);
        // Top fan.
        if (k > 0 && k < n - 1) idx.push(base + 1, base + (k + 1) * 2 + 1, base + k * 2 + 1);
      }
    }
  }
  return { positions: Float32Array.from(pos), indices: Uint32Array.from(idx) };
}

/** Recast settings. A cell as wide as the agent's radius: one cell of erosion keeps the narrow stairs open. */
const CS = 0.32, CH = 0.15;
export const NAV_CONFIG = {
  cs: CS,
  ch: CH,
  walkableSlopeAngle: AGENT.slope,
  walkableHeight: Math.ceil(AGENT.height / CH),
  walkableClimb: Math.floor(AGENT.climb / CH),
  walkableRadius: Math.ceil(AGENT.radius / CS - 1e-6),
  maxEdgeLen: Math.round(12 / CS),
  maxSimplificationError: 1.2,
  minRegionArea: 6,
  mergeRegionArea: 20,
  maxVertsPerPoly: 6,
  detailSampleDist: 6 * CS,
  detailSampleMaxError: CH,
};
/** Bump when the cached format or the bake changes in a way the hash cannot see. */
const NAV_FORMAT = 1;

/** FNV-1a over the geometry's bytes and the settings: the cache key. */
export function hashGeometry(g: NavGeometry, config: Record<string, number>) {
  let h = 0x811c9dc5;
  const mix = (bytes: Uint8Array) => {
    for (let i = 0; i < bytes.length; i++) {
      h ^= bytes[i];
      h = Math.imul(h, 0x01000193);
    }
  };
  mix(new Uint8Array(g.positions.buffer, g.positions.byteOffset, g.positions.byteLength));
  mix(new Uint8Array(g.indices.buffer, g.indices.byteOffset, g.indices.byteLength));
  mix(new TextEncoder().encode(JSON.stringify(config)));
  return `${(h >>> 0).toString(16)}-${g.indices.length}`;
}

function bakeInWorker(g: NavGeometry, config: Record<string, number>) {
  return new Promise<{ bytes: Uint8Array; ms: number; polygons: number }>((resolve, reject) => {
    if (typeof Worker === "undefined") return reject(new Error("no workers"));
    const worker = new Worker(new URL("./nav-worker.ts", import.meta.url), { type: "module" });
    const done = () => worker.terminate();
    const timer = setTimeout(() => {
      done();
      reject(new Error("timed out"));
    }, 60000);
    worker.onmessage = (e: MessageEvent<{ ok: boolean; bytes?: Uint8Array; ms?: number; polygons?: number; error?: string }>) => {
      clearTimeout(timer);
      done();
      if (e.data.ok && e.data.bytes) resolve({ bytes: e.data.bytes, ms: e.data.ms ?? 0, polygons: e.data.polygons ?? 0 });
      else reject(new Error(e.data.error ?? "bake failed"));
    };
    worker.onerror = e => {
      clearTimeout(timer);
      done();
      reject(new Error(e.message || "worker error"));
    };
    // Copies, so the page keeps its geometry for the main-thread fallback.
    worker.postMessage({ positions: g.positions.slice(), indices: g.indices.slice(), config });
  });
}

// A small IndexedDB store for baked meshes (one per town layout). Losing it only costs a bake.
const NAV_DB = "farshore-navmesh";
function openCache(): Promise<IDBDatabase | null> {
  return new Promise(resolve => {
    if (typeof indexedDB === "undefined") return resolve(null);
    const req = indexedDB.open(NAV_DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore("mesh");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}
async function cacheGet(key: string): Promise<Uint8Array | null> {
  const db = await openCache();
  if (!db) return null;
  return new Promise(resolve => {
    const req = db.transaction("mesh").objectStore("mesh").get(key);
    req.onsuccess = () => {
      db.close();
      resolve(req.result instanceof Uint8Array ? req.result : null);
    };
    req.onerror = () => {
      db.close();
      resolve(null);
    };
  });
}
async function cachePut(key: string, bytes: Uint8Array) {
  const db = await openCache();
  if (!db) return;
  await new Promise<void>(resolve => {
    const tx = db.transaction("mesh", "readwrite");
    const store = tx.objectStore("mesh");
    store.clear();
    store.put(bytes, key);
    tx.oncomplete = tx.onerror = tx.onabort = () => {
      db.close();
      resolve();
    };
  });
}

let ready: Promise<void> | null = null;
/** Load the embedded WebAssembly once per page. */
export function loadRecast() {
  ready ??= initRecast();
  return ready;
}

type P = { x: number; y: number; z: number };

export class Navigation {
  readonly navMesh: NavMesh;
  readonly query: NavMeshQuery;
  readonly crowd: Crowd;
  readonly report: NavReport;
  private player: CrowdAgent;
  private readonly half = { x: 2, y: 4, z: 2 };

  private constructor(navMesh: NavMesh, report: NavReport, maxAgents: number) {
    this.navMesh = navMesh;
    this.report = report;
    this.query = new NavMeshQuery(navMesh);
    this.crowd = new Crowd(navMesh, { maxAgents: maxAgents + 1, maxAgentRadius: 0.6 });
    // The player's proxy: never steered, teleported to the player each frame so walkers avoid him.
    this.player = this.crowd.addAgent({ x: 0, y: -100, z: 0 }, { radius: 0.42, height: 1.8, maxAcceleration: 0, maxSpeed: 0, collisionQueryRange: 0.1, separationWeight: 0, updateFlags: 0 });
  }

  /**
   * The mesh for this geometry: from the cache when the town has not changed
   * since the last visit, else baked in a worker (main thread if workers fail).
   */
  static async bake(geometry: NavGeometry, maxAgents: number): Promise<Navigation> {
    await loadRecast();
    const config = NAV_CONFIG;
    const key = `v${NAV_FORMAT}-${hashGeometry(geometry, config)}`;
    const t0 = performance.now();
    const cached = await cacheGet(key);
    if (cached) {
      try {
        const { navMesh } = importNavMesh(cached);
        const polygons = navMesh.getTile(0)?.header()?.polyCount() ?? 0;
        return new Navigation(navMesh, { ms: Math.round(performance.now() - t0), triangles: geometry.indices.length / 3, polygons, ok: true, source: "cache" }, maxAgents);
      } catch {
        /* A stale or damaged entry: bake again. */
      }
    }
    let baked: { bytes: Uint8Array; ms: number; polygons: number; source: NavReport["source"] } | null = null;
    try {
      baked = { ...(await bakeInWorker(geometry, config)), source: "worker" };
    } catch (err) {
      console.warn("[navigation] worker bake failed, baking on the page:", err);
    }
    if (!baked) {
      const t = performance.now();
      const result = generateSoloNavMesh(geometry.positions, geometry.indices, config);
      if (!result.success) throw new Error(`The navigation mesh could not be built: ${result.error}`);
      const polygons = result.navMesh.getTile(0)?.header()?.polyCount() ?? 0;
      const bytes = exportNavMesh(result.navMesh);
      void cachePut(key, bytes);
      return new Navigation(result.navMesh, { ms: Math.round(performance.now() - t), triangles: geometry.indices.length / 3, polygons, ok: true, source: "main" }, maxAgents);
    }
    void cachePut(key, baked.bytes);
    const { navMesh } = importNavMesh(baked.bytes);
    return new Navigation(navMesh, { ms: Math.round(baked.ms), triangles: geometry.indices.length / 3, polygons: baked.polygons, ok: true, source: baked.source }, maxAgents);
  }

  /**
   * Development: every triangle of the mesh with whether a walker starting at
   * `from` can reach it (the reachability map the acceptance check draws).
   */
  debugReach(from: P) {
    const [pos, idx] = getNavMeshPositionsAndIndices(this.navMesh);
    const tris: { x: number[]; z: number[]; y: number; reach: boolean }[] = [];
    for (let t = 0; t < idx.length; t += 3) {
      const xs = [0, 1, 2].map(k => pos[idx[t + k] * 3]), ys = [0, 1, 2].map(k => pos[idx[t + k] * 3 + 1]), zs = [0, 1, 2].map(k => pos[idx[t + k] * 3 + 2]);
      const c = { x: (xs[0] + xs[1] + xs[2]) / 3, y: (ys[0] + ys[1] + ys[2]) / 3, z: (zs[0] + zs[1] + zs[2]) / 3 };
      const path = this.path(from, c);
      const end = path[path.length - 1];
      tris.push({ x: xs, z: zs, y: c.y, reach: !!end && Math.hypot(end.x - c.x, end.z - c.z) < 0.6 && Math.abs(end.y - c.y) < 1 });
    }
    return tris;
  }

  /** The nearest point on the mesh (or null if nothing within a few metres). */
  snap(p: P, range = 3): P | null {
    const r = this.query.findClosestPoint(p, { halfExtents: { x: range, y: 6, z: range } });
    return r.success && r.polyRef ? { x: r.point.x, y: r.point.y, z: r.point.z } : null;
  }

  /** A path's corners (for tests and the dev view), or [] when there is none. */
  path(from: P, to: P): P[] {
    const r = this.query.computePath(from, to, { halfExtents: this.half });
    return r.success ? r.path.map(p => ({ x: p.x, y: p.y, z: p.z })) : [];
  }

  addWalker(at: P, o: { radius?: number; speed?: number } = {}) {
    const snapped = this.snap(at) ?? at;
    return this.crowd.addAgent(snapped, {
      radius: o.radius ?? AGENT.radius,
      height: AGENT.height,
      maxAcceleration: 6,
      maxSpeed: o.speed ?? 1.35,
      collisionQueryRange: 2.6,
      pathOptimizationRange: 12,
      separationWeight: 1.6,
      // Anticipate turns, avoid obstacles, separate, optimise visibility and topology.
      updateFlags: 1 | 2 | 4 | 8 | 16,
      obstacleAvoidanceType: 3,
    });
  }

  removeWalker(agent: CrowdAgent) {
    this.crowd.removeAgent(agent);
  }

  /** Each frame: the player's proxy follows him, then the crowd steps. */
  update(dt: number, player: P, velocity: P) {
    this.player.teleport(player);
    this.player.requestMoveVelocity(velocity);
    this.crowd.update(Math.min(dt, 0.1));
  }

  dispose() {
    this.crowd.destroy();
    this.query.destroy();
    this.navMesh.destroy();
  }
}
