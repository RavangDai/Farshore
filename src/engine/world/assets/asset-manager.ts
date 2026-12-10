// AssetManager: everything the open world downloads, with real progress.
//
// Bytes are fetched here (so the loading screen shows bytes actually
// received, never a made-up percentage), then handed to Babylon: GLBs become
// AssetContainers, images become textures. Every file is same-origin under
// /assets: nothing loads from a CDN. Babylon's meshopt decoder would fetch a
// script from its CDN and start blob workers, both of which the site's CSP
// forbids, so it is replaced with the decoder three.js already ships (a
// WebAssembly module embedded in the bundle).

import type { Scene } from "@babylonjs/core/scene";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import { MeshoptCompression } from "@babylonjs/core/Meshes/Compression/meshoptCompression";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import "@babylonjs/loaders/glTF/2.0";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

let decoderInstalled = false;
function installMeshoptDecoder() {
  if (decoderInstalled) return;
  decoderInstalled = true;
  const shim = {
    async decodeGltfBufferAsync(source: Uint8Array, count: number, stride: number, mode: "ATTRIBUTES" | "TRIANGLES" | "INDICES", filter?: string) {
      await MeshoptDecoder.ready;
      const target = new Uint8Array(count * stride);
      MeshoptDecoder.decodeGltfBuffer(target, count, stride, source, mode, filter);
      return target;
    },
    dispose() {},
  };
  (MeshoptCompression as unknown as { _Default: unknown })._Default = shim;
}

export type Progress = (received: number, total: number) => void;

/** Fetch a same-origin file, reporting bytes received. */
export async function fetchBytes(url: string, onProgress?: Progress, signal?: AbortSignal): Promise<Uint8Array> {
  const response = await fetch(url, { signal, cache: "force-cache" });
  if (!response.ok) throw new Error(`${url}: ${response.status} ${response.statusText}`);
  const total = Number(response.headers.get("content-length")) || 0;
  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    onProgress?.(bytes.length, bytes.length);
    return bytes;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    onProgress?.(received, Math.max(total, received));
  }
  const out = new Uint8Array(received);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  onProgress?.(received, received);
  return out;
}

/** Reads the JSON chunk of a GLB (for per-animation extras the Babylon loader drops). */
export function glbJson(bytes: Uint8Array): { animations?: { name?: string; extras?: Record<string, unknown> }[] } & Record<string, unknown> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== 0x46546c67) throw new Error("Not a GLB file");
  const length = view.getUint32(12, true);
  return JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + length)));
}

export async function loadContainer(bytes: Uint8Array, scene: Scene, name: string): Promise<AssetContainer> {
  installMeshoptDecoder();
  return LoadAssetContainerAsync(bytes, scene, { pluginExtension: ".glb", name });
}

/**
 * A planned download: the loading screen sums every entry's bytes. Sizes come
 * from world-manifest.json (written by scripts/build-world-assets.mjs), so the
 * total is known before the first byte arrives.
 */
export type Planned = { url: string; bytes: number };

export class DownloadPlan {
  private received = new Map<string, number>();
  private planned: Map<string, number>;
  constructor(entries: Planned[], private onChange: (done: number, total: number) => void) {
    this.planned = new Map(entries.map(e => [e.url, e.bytes]));
  }
  get total() {
    let n = 0;
    for (const v of this.planned.values()) n += v;
    return n;
  }
  get done() {
    let n = 0;
    for (const [url, v] of this.received) n += Math.min(v, this.planned.get(url) ?? v);
    return n;
  }
  /** Fetches a planned file and reports its progress into the whole. */
  fetch(url: string, signal?: AbortSignal) {
    if (!this.planned.has(url)) this.planned.set(url, 0);
    return fetchBytes(
      url,
      (got, total) => {
        if (!this.planned.get(url)) this.planned.set(url, total);
        this.received.set(url, got);
        this.onChange(this.done, this.total);
      },
      signal,
    );
  }
  /** Marks a file (a texture Babylon fetches itself) as received. */
  complete(url: string) {
    this.received.set(url, this.planned.get(url) ?? 0);
    this.onChange(this.done, this.total);
  }
}

/**
 * A texture from bytes already fetched (so its download counted toward progress). The
 * image goes to Babylon as a Blob under a "data:" name: Babylon decodes it with
 * createImageBitmap (WebGPU) or an <img> on an object URL (WebGL 2). Handing it a blob:
 * URL instead would make Babylon re-fetch it, which the site's CSP (connect-src) blocks.
 */
export function textureFromBytes(bytes: Uint8Array, name: string, scene: Scene, options: { srgb?: boolean; noMipmap?: boolean; invertY?: boolean } = {}) {
  const type = name.endsWith(".webp") ? "image/webp" : name.endsWith(".png") ? "image/png" : "image/jpeg";
  const blob = new Blob([bytes as BlobPart], { type });
  return new Promise<Texture>((resolve, reject) => {
    const tex: Texture = new Texture(`data:${name}`, scene, {
      noMipmap: !!options.noMipmap,
      invertY: options.invertY ?? true,
      samplingMode: Texture.TRILINEAR_SAMPLINGMODE,
      mimeType: type,
      buffer: blob,
      onLoad: () => resolve(tex),
      onError: (message?: string) => reject(new Error(`Texture ${name} did not decode${message ? `: ${message}` : ""}`)),
    });
    tex.name = name;
    tex.gammaSpace = options.srgb !== false;
    tex.anisotropicFilteringLevel = 8;
  });
}
