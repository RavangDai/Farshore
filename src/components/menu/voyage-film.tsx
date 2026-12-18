"use client";
import { useEffect, useRef, useState, type Ref } from "react";
import { ArrowRight, SkipForward } from "lucide-react";
import { trials, type TrialId } from "../../lib/arcade/arcade";
import { captionAt, cuesBetween, type Caption } from "../../lib/story/cinema";
import { VOYAGE_DURATION, voyageCaptions, voyageCues, voyageShot } from "../../lib/story/voyage";
import { crossingLines } from "../../lib/story/crossing";
import type { SoundName } from "../../lib/audio/sounds";
import type { VoyageQuality, VoyageScene } from "../../engine/voyage/voyage-scene";
import { HERO, cap } from "../../lib/lore/names";

/**
 * The voyage between islands, in real time: the Farshore crossing the
 * Sundered Sea from the trial just won to the next (engine/voyage/
 * voyage-scene.ts, loaded on demand). The timeline is lib/story/voyage.ts;
 * this screen runs the clock, plays the cues, shows the captions under the
 * letterbox and ends the film. Enter, Space, Escape or the button skip it.
 *
 * If the scene cannot be built (no WebGL 2), `onFail` lets the caller fall
 * back to the painted film. With reduced motion the game never opens it.
 */

type Props = {
  /** The trial just won (its island falls astern; its stone lights in the prow). */
  from: TrialId;
  /** The trial ahead. */
  to: TrialId;
  /** Every trial cleared so far (the ship's marks and stones). */
  cleared: readonly TrialId[];
  quality: VoyageQuality;
  preview?: boolean;
  headingRef?: Ref<HTMLElement>;
  onSound: (name: SoundName, gain?: number, pan?: number) => void;
  onDone: () => void;
  onFail: () => void;
};

/** When the narrator's line about the island ahead comes up (after the revelation). */
const LINE_AT = 7.4;

export function VoyageFilm(props: Props) {
  const { from, to, cleared, quality, preview = false, headingRef } = props;
  const host = useRef<HTMLDivElement>(null);
  const fade = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [late, setLate] = useState(false);
  const [caption, setCaption] = useState<Caption | null>(null);
  const [line, setLine] = useState(false);
  const finished = useRef(false);
  // The loop reads the latest callbacks without restarting.
  const live = useRef(props);
  live.current = props;

  const toIndex = trials.findIndex(t => t.id === to), trial = trials[toIndex];
  const fromIndex = trials.findIndex(t => t.id === from);
  const hasStone = cleared.includes(from);
  const captions = useRef(voyageCaptions({ id: from, number: fromIndex + 1, title: trials[fromIndex].title }, { number: toIndex + 1, title: trial.title, kind: trial.kind }, hasStone ? cleared.length : 0));

  function finish() {
    if (finished.current) return;
    finished.current = true;
    live.current.onDone();
  }

  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key !== "Enter" && e.key !== " " && e.key !== "Escape") return;
      if (e.key !== "Escape" && (e.target as HTMLElement).closest("button")) return;
      e.preventDefault();
      e.stopPropagation();
      finish();
    }
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, []);

  useEffect(() => {
    let world: VoyageScene | null = null, frame = 0, cancelled = false;
    const cues = voyageCues(to, hasStone);
    let t = 0, last = 0, shown: Caption | null = null, lineShown = false, held = false;

    import("../../engine/voyage/voyage-scene").then(async ({ VoyageScene }) => {
      if (cancelled || !host.current) return;
      try {
        world = new VoyageScene(host.current, { from, to, cleared, quality });
        world.render(0);
      } catch {
        world?.dispose();
        world = null;
        live.current.onFail();
        return;
      }
      // The shaders compile first (a slow machine still starts the film after a moment).
      await Promise.race([world.ready, new Promise(r => window.setTimeout(r, 4000))]);
      if (cancelled || !world) return;
      setReady(true);
      // Development builds expose the voyage, so a browser check can hold it and seek it frame by frame.
      if (process.env.NODE_ENV !== "production") (window as unknown as { farshoreVoyage?: unknown }).farshoreVoyage = { world, seek: (to: number) => { t = Math.max(0, Math.min(VOYAGE_DURATION, to)); }, hold: (on: boolean) => { held = on; }, time: () => t };
      const tick = (now: number) => {
        if (!world) return;
        // At most a tenth of a second per frame: a hidden tab or a stall pauses the voyage rather than skipping it.
        const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
        last = now;
        const before = t;
        if (!held) t = Math.min(VOYAGE_DURATION, t + dt);
        try {
          world.render(t);
        } catch {
          live.current.onFail();
          return;
        }
        for (const cue of cuesBetween(cues, before, t)) live.current.onSound(cue.sound, cue.gain, cue.pan);
        const next = captionAt(captions.current, t);
        if (next !== shown) { shown = next; setCaption(next); }
        if (!lineShown && t >= LINE_AT) { lineShown = true; setLine(true); }
        if (fade.current) fade.current.style.opacity = String(voyageShot(t, hasStone).fade);
        if (t >= VOYAGE_DURATION) { finish(); return; }
        frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    }).catch(() => { if (!cancelled) live.current.onFail(); });

    // If the scene is slow to build, say so rather than show a black screen.
    const slow = window.setTimeout(() => setLate(true), 1500);
    return () => {
      cancelled = true;
      clearTimeout(slow);
      cancelAnimationFrame(frame);
      world?.dispose();
      world = null;
    };
    // `cleared` is read once: the voyage shows the ship as she sailed.
  }, [from, to, quality, hasStone]);

  const skipLabel = preview ? "End the preview" : "Skip the voyage and open the briefing";

  return (
    <main className="fs-mythic fs-voyage" data-kind="voyage" data-ready={ready || undefined} tabIndex={-1} aria-labelledby="fs-voyage-title" ref={headingRef}>
      <div ref={host} className="fs-mythic-stage" aria-hidden="true" />
      <span className="fs-letterbox fs-letterbox-top fs-mythic-bar" aria-hidden="true" />
      <span className="fs-letterbox fs-letterbox-bottom fs-mythic-bar" aria-hidden="true" />
      {!ready && <p className="fs-mythic-loading" role="status">{late ? `${cap(HERO.ship)} is putting to sea…` : ""}</p>}
      <header className="fs-mythic-top"><span>{String(fromIndex + 1).padStart(2, "0")} {trials[fromIndex].title} <ArrowRight size={12} aria-label="to" /> {String(toIndex + 1).padStart(2, "0")} {trial.title}</span><small data-rival={preview ? "preview" : "waiting"}>{preview ? "Preview" : `${trial.character} awaits`}</small></header>
      {line && <p className="fs-mythic-line" aria-live="polite"><span>The narrator</span>{crossingLines[to]}</p>}
      <section className="fs-mythic-caption" data-show={caption ? "" : undefined} aria-live="polite">
        {caption && <>
          <span className="fs-mythic-eyebrow">{caption.eyebrow}</span>
          <h1 id="fs-voyage-title" key={caption.title}>{caption.title}</h1>
          {caption.line && <p className={caption.story ? "fs-mythic-story" : undefined}>{caption.line}</p>}
        </>}
        {!caption && <h1 id="fs-voyage-title" className="sr-only">{cap(HERO.ship)} sails on to {trial.title}</h1>}
      </section>
      <div ref={fade} className="fs-mythic-flash" data-kind="journey" aria-hidden="true" />
      <button className="fs-crossing-skip fs-mythic-skip" onClick={finish} aria-label={skipLabel}>
        Skip <SkipForward size={15} /><kbd>Enter</kbd>
      </button>
    </main>
  );
}
