// Bakes a navigation mesh off the main thread, so the loading screen keeps
// moving while Recast works. Receives the walkable geometry and the bake
// settings, answers with the serialised mesh (Detour's own format) and the
// time it took. The page imports it back with importNavMesh.

import { init, exportNavMesh } from "recast-navigation";
import { generateSoloNavMesh } from "recast-navigation/generators";

type Request = { positions: Float32Array; indices: Uint32Array; config: Record<string, number> };

self.onmessage = async (e: MessageEvent<Request>) => {
  try {
    await init();
    const t0 = performance.now();
    const result = generateSoloNavMesh(e.data.positions, e.data.indices, e.data.config);
    const ms = performance.now() - t0;
    if (!result.success) {
      (self as unknown as Worker).postMessage({ ok: false, error: String(result.error) });
      return;
    }
    const polygons = result.navMesh.getTile(0)?.header()?.polyCount() ?? 0;
    const bytes = exportNavMesh(result.navMesh);
    result.navMesh.destroy();
    (self as unknown as Worker).postMessage({ ok: true, bytes, ms, polygons }, [bytes.buffer]);
  } catch (err) {
    (self as unknown as Worker).postMessage({ ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
