import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

// A WebGL context outlives dispose(): three.js and Babylon free the buffers and
// textures but leave the context itself alive until the browser collects the
// canvas, which may never happen. A session plays eight trials and sails seven
// crossings, and Chrome refuses new contexts once enough are held (the crawl of
// 2026-12-18 saw "A WebGL context could not be created" after a few rounds).
// Every place that makes a context must therefore release it explicitly.

const root = path.resolve(import.meta.dirname, "..");
const sources = [];
const walk = dir => {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else if (/\.(ts|tsx)$/.test(name)) sources.push(full);
  }
};
walk(path.join(root, "src"));

const creators = sources
  .map(file => ({ file: path.relative(root, file).replaceAll("\\", "/"), text: readFileSync(file, "utf8") }))
  .filter(({ text }) => /new THREE\.WebGLRenderer\(|new WebGLRenderer\(|new Engine\(|getContext\("webgl/.test(text));

test("the game's WebGL contexts are made in known places", () => {
  assert.deepEqual(creators.map(c => c.file).sort(), [
    "src/components/cinema/sea-swell.tsx",
    "src/engine/trials/sea-stage.ts",
    "src/engine/voyage/voyage-scene.ts",
    "src/engine/world/core/engine-manager.ts",
    "src/lib/render/cave-world.ts",
    "src/lib/render/glasshouse-world.ts",
    "src/lib/render/hall-world.ts",
    "src/lib/render/lotus-world.ts",
    "src/lib/render/strait-sea.ts",
  ]);
});

test("every WebGL context is released when its scene is disposed", () => {
  for (const { file, text } of creators) {
    if (/new THREE\.WebGLRenderer\(|new WebGLRenderer\(/.test(text)) {
      assert.match(text, /renderer\.forceContextLoss\(\)/, `${file} disposes its three.js renderer without forceContextLoss()`);
    }
    if (/new Engine\(/.test(text)) {
      const options = [...text.matchAll(/new Engine\([^;]*?\{([^}]*)\}/g)].map(m => m[1]);
      assert.ok(options.length > 0, `${file}: Babylon Engine options not found`);
      for (const o of options) assert.match(o, /loseContextOnDispose:\s*true/, `${file} makes a Babylon Engine without loseContextOnDispose: true`);
    }
    if (/getContext\("webgl/.test(text)) {
      assert.match(text, /WEBGL_lose_context"\)\?\.loseContext\(\)/, `${file} makes a raw WebGL context without losing it on dispose`);
    }
  }
});
