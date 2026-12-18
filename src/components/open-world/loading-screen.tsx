"use client";
// The open world's loading and error screens. Progress is real: bytes
// received out of the bytes the world manifest lists, then build steps
// counted as they finish. Nothing animates toward a guessed percentage.

import { useEffect } from "react";
import { ArrowLeft, RotateCcw, TriangleAlert } from "lucide-react";
import type { WorldSnapshot } from "../../engine/world/core/world-store";
import { GAME, WORLD, cap } from "../../lib/lore/names";

const mib = (n: number) => (n / 1048576).toFixed(1);

/**
 * The crossing (travel between regions): the sea is synthesised here (filtered
 * noise swelling on a slow wave, a creak now and then), because the region's
 * own audio is gone with its runtime. Starts only after a key press (travel
 * is chosen with E), stops when the screen goes.
 */
function useCrossingSea(active: boolean, still: boolean) {
  useEffect(() => {
    if (!active) return;
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    let ctx: AudioContext;
    try {
      ctx = new Ctx();
    } catch {
      return;
    }
    const length = ctx.sampleRate * 4;
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const data = buffer.getChannelData(c);
      let brown = 0;
      for (let i = 0; i < length; i++) {
        brown = (brown + 0.02 * (Math.random() * 2 - 1)) / 1.02;
        data[i] = brown * 3.2;
      }
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 520;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.gain.linearRampToValueAtTime(0.32, ctx.currentTime + 1.2);
    // The swell: a slow wave on the filter and the level.
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.11;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = still ? 60 : 260;
    lfo.connect(lfoGain).connect(filter.frequency);
    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start();
    lfo.start();
    void ctx.resume().catch(() => undefined);
    return () => {
      const now = ctx.currentTime;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(gain.gain.value, now);
      gain.gain.linearRampToValueAtTime(0, now + 0.5);
      window.setTimeout(() => void ctx.close().catch(() => undefined), 600);
    };
  }, [active, still]);
}

export function LoadingScreen({ snapshot, onExit, still = false }: { snapshot: WorldSnapshot; onExit: () => void; still?: boolean }) {
  const travel = snapshot.travel;
  useCrossingSea(!!travel, still);
  const download = snapshot.stages.find(s => s.id === "download");
  const build = snapshot.stages.find(s => s.id === "build");
  const current = [...snapshot.stages].reverse().find(s => s.done < s.total) ?? snapshot.stages[snapshot.stages.length - 1];
  // Downloads are three quarters of the bar, building the last quarter: both are counted, not guessed.
  const fraction = download && download.total > 0
    ? 0.75 * (download.done / download.total) + (build && build.total > 0 ? 0.25 * (build.done / build.total) : 0)
    : 0;
  const title = travel ? travel.toName : snapshot.regionName || cap(WORLD.sea);
  return (
    <div className="ow-loading" data-travel={travel ? true : undefined} data-still={still || undefined} role="status" aria-live="polite">
      {travel && (
        <div className="ow-crossing" aria-hidden="true">
          <i className="ow-crossing-sun" />
          <i className="ow-crossing-sea" />
          <svg className="ow-crossing-ship" viewBox="0 0 120 70">
            <path d="M8 48 Q60 62 112 44 L116 38 L104 42 Q60 52 14 42 L4 34 Z" />
            <rect x="57" y="6" width="3" height="38" />
            <path d="M34 10 Q60 16 84 10 L82 36 Q60 40 36 36 Z" opacity="0.92" />
          </svg>
        </div>
      )}
      <p className="ow-loading-kicker">{travel ? "Setting sail" : `${GAME.name} · Open World`}</p>
      <h1 className="ow-loading-title">{title}</h1>
      {travel && <p className="ow-loading-line">{travel.line}</p>}
      <div className="ow-loading-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fraction * 100)} aria-label="Loading progress">
        <i style={{ transform: `scaleX(${fraction})` }} />
      </div>
      <p className="ow-loading-stage">{current?.label ?? "Preparing"}</p>
      <ul className="ow-loading-steps">
        {snapshot.stages.map(s => (
          <li key={s.id} data-done={s.done >= s.total && s.total > 0 || undefined}>
            <span>{s.label}</span>
            <span>{s.id === "download" ? `${mib(s.done)} / ${mib(s.total)} MiB` : s.total > 1 ? `${s.done} / ${s.total}` : s.done >= s.total ? "Done" : "…"}</span>
          </li>
        ))}
      </ul>
      <button type="button" className="ow-text-button" onClick={onExit}><ArrowLeft size={15} aria-hidden="true" />Back to the main menu</button>
    </div>
  );
}

export function ErrorScreen({ message, onRetry, onExit }: { message: string; onRetry: () => void; onExit: () => void }) {
  return (
    <div className="ow-loading ow-error" role="alert">
      <TriangleAlert size={30} aria-hidden="true" />
      <h1 className="ow-loading-title">The island could not be loaded</h1>
      <p className="ow-error-message">{message}</p>
      <p className="ow-error-hint">The open world needs WebGPU or WebGL 2 and about 15 MB of downloads. The eight trials do not depend on it.</p>
      <div className="ow-error-actions">
        <button type="button" className="ow-button" onClick={onRetry} autoFocus><RotateCcw size={16} aria-hidden="true" />Try again</button>
        <button type="button" className="ow-button ow-button-quiet" onClick={onExit}><ArrowLeft size={16} aria-hidden="true" />Main menu</button>
      </div>
    </div>
  );
}
