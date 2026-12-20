"use client";
import { useEffect, useRef } from "react";
import { TITLE_DETAIL as D, shipMotion, type Poly } from "../../lib/cinema/detail-layers";
import { dialogOpen } from "./fx-kit";

/**
 * The living sea on the title painting: one WebGL pass redraws the painting's
 * own water with a slow swell rolling towards the camera, from nothing at the
 * horizon to a few pixels in the foreground, and lets the ship ride it as one
 * rigid body (a gentle bob and roll), so its rigging never warps. A mask built
 * from the measured outlines in detail-layers.ts keeps the cliff, the
 * lighthouse and the rocks still. Where nothing moves the canvas is
 * transparent and the painting beneath shows through, so there is no seam;
 * until the texture is ready, or without WebGL 2, the painting simply stays
 * still. Mounted only when the backdrop moves (not in reduced motion, not on
 * Lite), it skips frames while hidden, paused by a film or under a dialog.
 */

const ART_W = 1672, ART_H = 941;
/** The mask is drawn at a quarter of the painting's size and blurred: its edges are feathered, not traced. */
const MW = 418, MH = 236;

const VERT = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = vec2(p.x, 1.0 - p.y);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

// The swell: three wave trains on the sea plane. Distance from the camera grows
// as the water nears the horizon, so the same waves crowd together there while
// their height fades to nothing.
const FRAG = `#version 300 es
precision highp float;
uniform sampler2D uArt;
uniform sampler2D uMask;
uniform vec2 uSize;
uniform float uTime;
uniform float uHorizon;
uniform float uAmp;
uniform float uBob;
uniform float uRoll;
uniform vec2 uPivot;
in vec2 vUv;
out vec4 outColor;
void main() {
  vec2 m = texture(uMask, vUv).rg;
  float a = max(m.r, m.g);
  if (a < 0.004) { outColor = vec4(0.0); return; }
  vec2 p = vUv * uSize;
  float below = max(p.y - uHorizon * uSize.y, 0.0);
  float depth = clamp(below / (uSize.y * (1.0 - uHorizon)), 0.0, 1.0);
  float z = 1000.0 / (below + 12.0);
  float x = (p.x - 0.5 * uSize.x) / (below + 12.0);
  float t = uTime;
  float w1 = sin(16.0 * z + 7.5 * x + 0.9 * t);
  float w2 = sin(26.0 * z - 11.0 * x + 1.35 * t + 1.7);
  float w3 = sin(45.0 * z + 19.0 * x + 2.1 * t + 4.1);
  float amp = uAmp * pow(depth, 1.35);
  vec2 wave = amp * vec2(0.35 * cos(26.0 * z - 11.0 * x + 1.35 * t + 2.4), 0.62 * w1 + 0.28 * w2 + 0.10 * w3);
  float c = cos(uRoll), s = sin(uRoll);
  vec2 q = p - uPivot - vec2(0.0, uBob);
  q = vec2(c * q.x + s * q.y, -s * q.x + c * q.y) + uPivot;
  vec2 src = p + wave * m.r + (q - p) * m.g;
  vec3 col = texture(uArt, clamp(src / uSize, vec2(0.0), vec2(1.0))).rgb;
  float alpha = clamp(a * 3.0, 0.0, 1.0);
  outColor = vec4(col * alpha, alpha);
}`;

/** A separable box blur, run three times (close to a Gaussian). */
function blur(src: Float32Array, w: number, h: number, r: number) {
  const tmp = new Float32Array(src.length);
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) {
      let acc = 0;
      for (let x = -r; x <= r; x++) acc += src[y * w + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x++) {
        tmp[y * w + x] = acc / (2 * r + 1);
        acc += src[y * w + Math.min(w - 1, x + r + 1)] - src[y * w + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (let y = 0; y < h; y++) {
        src[y * w + x] = acc / (2 * r + 1);
        acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
      }
    }
  }
}

/** The mask: red is open water (the swell), green is the ship (rigid). */
function buildMask(): Uint8Array {
  const canvas = document.createElement("canvas");
  canvas.width = MW; canvas.height = MH;
  const g = canvas.getContext("2d", { willReadFrequently: true })!;
  const fill = (poly: Poly) => {
    g.beginPath();
    poly.forEach(([x, y], i) => (i ? g.lineTo((x / 100) * MW, (y / 100) * MH) : g.moveTo((x / 100) * MW, (y / 100) * MH)));
    g.closePath();
    g.fill();
  };
  const read = () => {
    const d = g.getImageData(0, 0, MW, MH).data, out = new Float32Array(MW * MH);
    for (let i = 0; i < out.length; i++) out[i] = d[i * 4 + 3] / 255;
    return out;
  };
  g.fillStyle = "#fff";
  g.fillRect(0, (D.horizon / 100) * MH, MW, MH);
  g.globalCompositeOperation = "destination-out";
  fill(D.ship);
  D.rock.forEach(fill);
  const water = read();
  g.globalCompositeOperation = "source-over";
  g.clearRect(0, 0, MW, MH);
  fill(D.ship);
  const ship = read();
  blur(water, MW, MH, 4);
  blur(ship, MW, MH, 3);
  const out = new Uint8Array(MW * MH * 4);
  for (let i = 0; i < MW * MH; i++) {
    out[i * 4] = Math.round(water[i] * 255);
    out[i * 4 + 1] = Math.round(ship[i] * 255);
    out[i * 4 + 3] = 255;
  }
  return out;
}

function compile(gl: WebGL2RenderingContext, type: number, source: string) {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, source);
  gl.compileShader(s);
  return s;
}

export function SeaSwell({ src, paused }: { src: string; paused: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const pausedRef = useRef(paused);
  const wake = useRef<() => void>(() => {});
  pausedRef.current = paused;
  useEffect(() => { if (!paused) wake.current(); }, [paused]);

  useEffect(() => {
    // A fresh canvas per mount: a released context cannot be had again from the same element (React remounts in development).
    const host = ref.current;
    if (!host) return;
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: "low-power" });
    if (!gl) return;
    host.appendChild(canvas);
    let live = true, raf = 0, ready = false;

    const vs = compile(gl, gl.VERTEX_SHADER, VERT), fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
    const program = gl.createProgram()!;
    gl.attachShader(program, vs); gl.attachShader(program, fs);
    gl.linkProgram(program);
    const linked = gl.getProgramParameter(program, gl.LINK_STATUS);
    const vao = gl.createVertexArray();
    const art = gl.createTexture(), mask = gl.createTexture();
    const u = (name: string) => gl.getUniformLocation(program, name);
    const loc = { art: u("uArt"), mask: u("uMask"), size: u("uSize"), time: u("uTime"), horizon: u("uHorizon"), amp: u("uAmp"), bob: u("uBob"), roll: u("uRoll"), pivot: u("uPivot") };

    const fit = () => {
      // Never more pixels than the painting has: beyond that it is only upscaled, as the image beneath is.
      const w = canvas.offsetWidth, h = canvas.offsetHeight, ratio = Math.min(window.devicePixelRatio || 1, ART_W / Math.max(1, w));
      canvas.width = Math.max(1, Math.round(w * ratio)); canvas.height = Math.max(1, Math.round(h * ratio));
    };
    fit();
    const resize = new ResizeObserver(fit);
    resize.observe(canvas);

    const draw = (now: number) => {
      raf = 0;
      if (!live || !ready || pausedRef.current || document.hidden) return;
      if (!dialogOpen()) {
        const t = now / 1000, m = shipMotion(t);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.useProgram(program);
        gl.bindVertexArray(vao);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, art);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, mask);
        gl.uniform1i(loc.art, 0); gl.uniform1i(loc.mask, 1);
        gl.uniform2f(loc.size, ART_W, ART_H);
        gl.uniform1f(loc.time, t);
        gl.uniform1f(loc.horizon, D.horizon / 100);
        gl.uniform1f(loc.amp, D.swellAmp);
        gl.uniform1f(loc.bob, m.bob);
        gl.uniform1f(loc.roll, m.roll);
        gl.uniform2f(loc.pivot, (D.pivot[0] / 100) * ART_W, (D.pivot[1] / 100) * ART_H);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      raf = requestAnimationFrame(draw);
    };
    const start = () => { if (live && ready && !raf && !pausedRef.current && !document.hidden) raf = requestAnimationFrame(draw); };
    wake.current = start;
    const visibility = () => start();
    document.addEventListener("visibilitychange", visibility);
    const lost = (e: Event) => { e.preventDefault(); live = false; cancelAnimationFrame(raf); canvas.style.visibility = "hidden"; };
    canvas.addEventListener("webglcontextlost", lost);

    if (linked) {
      gl.bindTexture(gl.TEXTURE_2D, mask);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, MW, MH, 0, gl.RGBA, gl.UNSIGNED_BYTE, buildMask());
      const img = new Image();
      img.decoding = "async";
      img.src = src;
      img.decode().then(() => {
        if (!live) return;
        gl.bindTexture(gl.TEXTURE_2D, art);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        ready = true;
        start();
      }, () => {});
    }

    return () => {
      live = false;
      cancelAnimationFrame(raf);
      resize.disconnect();
      wake.current = () => {};
      document.removeEventListener("visibilitychange", visibility);
      canvas.removeEventListener("webglcontextlost", lost);
      gl.deleteTexture(art); gl.deleteTexture(mask);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program); gl.deleteShader(vs); gl.deleteShader(fs);
      // A context outlives its canvas unless it is released (tests/webgl-contexts.test.mjs).
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      canvas.remove();
    };
  }, [src]);

  return <div ref={ref} className="cn-swell" aria-hidden="true" />;
}
