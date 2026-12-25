"use client";
import { useEffect, useRef, useState, type CSSProperties, type Ref } from "react";
import { SkipForward } from "lucide-react";
import { trials, type TrialId } from "../../lib/arcade/arcade";
import { captionAt, cuesBetween, typeset, type Caption } from "../../lib/story/cinema";
import { tableauAt, voyageCaptions, voyageCues, voyageDuration, voyageFade, voyageNarration, voyageSounds, voyageTableaux, wordsLight, wordsReach } from "../../lib/story/voyage";
import { TIER_KEY, VOYAGE_TIER_ORDER, noteFrameTimes, voyageTier, type VoyageTier } from "../../lib/story/voyage-quality";
import { crossingLines } from "../../lib/story/crossing";
import type { SoundName } from "../../lib/audio/sounds";
import type { VoyageQuality, VoyageScene } from "../../engine/voyage/voyage-scene";
import { HERO, cap } from "../../lib/lore/names";
import { STONE_COLOURS, STORY_ORDER } from "../../systems/ship/voyage-marks";

/**
 * The voyage between islands, in real time: the Farshore crossing the
 * Sundered Sea from the trial just won to the next (engine/voyage/
 * voyage-scene.ts, loaded on demand). The timeline is lib/story/voyage.ts;
 * this screen runs the clock, plays the cues, shows one caption or the
 * narrator's line at a time in the lower third and ends the film. Enter, Space, Escape, a controller's
 * A, B or Start, or the button skip it.
 *
 * Nothing plays until the whole scene has loaded and compiled; if it cannot be
 * built (no WebGL 2, a file missing, too slow to load), `onFail` lets the
 * caller fall back to the painted film. With reduced motion (`still`) the same
 * scene is shown as a few composed stills, one per caption, faded through black.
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
  /** Reduced motion: composed stills instead of the moving film. */
  still?: boolean;
  headingRef?: Ref<HTMLElement>;
  onSound: (name: SoundName, gain?: number, pan?: number, distance?: number) => void;
  /** Renders the film's sounds ahead (they are made in code the first time they play, up to a third of a second each). */
  onPrepare?: (names: SoundName[]) => Promise<void> | void;
  onDone: () => void;
  onFail: () => void;
};

/**
 * When the painted film takes over from a scene still loading: nothing finished for LOAD_STALL, or LOAD_LIMIT
 * in all. A slow GPU (the Gale Reaches at Cinematic on a laptop on battery) takes well over 20 s yet works.
 */
const LOAD_STALL = 20000, LOAD_LIMIT = 60000;

function chooseTier(quality: VoyageQuality): VoyageTier {
  const forced = (window as unknown as { __farshoreVoyageTier?: string }).__farshoreVoyageTier;
  if (forced && VOYAGE_TIER_ORDER.includes(forced as VoyageTier)) return forced as VoyageTier;
  let stored: string | null = null;
  try { stored = localStorage.getItem(TIER_KEY); } catch { /* Storage is optional. */ }
  return voyageTier(quality, stored);
}

export function VoyageFilm(props: Props) {
  const { from, to, cleared, quality, preview = false, still = false, headingRef } = props;
  const host = useRef<HTMLDivElement>(null);
  const fade = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLElement>(null);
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
  const captions = useRef(voyageCaptions({ id: from, number: fromIndex + 1, title: trials[fromIndex].title }, { number: toIndex + 1, title: trial.title, kind: trial.kind }, hasStone ? cleared.length : 0, to));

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
    let deadline = 0;
    const cues = voyageCues(to, hasStone);
    const duration = voyageDuration(to);
    const narration = voyageNarration(to);
    const stills = still ? voyageTableaux(to, captions.current) : null;
    // The still crossing: how long it has run, the tableau showing, and the frames left to draw of it.
    let clock = 0, showing = -1, settle = 0;
    const redraw = new ResizeObserver(() => { settle = Math.max(settle, 4); });
    const tier = chooseTier(quality);
    const frames: number[] = [];
    let t = 0, last = 0, shown: Caption | null = null, lineShown = false, held = false;
    // A controller button already down when the film opens (the trial's last press) does not skip it.
    const padDown = new Set<string>();
    let padPrimed = false;
    const pad = () => {
      const pads = navigator.getGamepads?.() ?? [];
      let skip = false;
      for (const p of pads) {
        if (!p) continue;
        for (const b of [0, 1, 9]) {
          const id = `${p.index}:${b}`, down = !!p.buttons[b]?.pressed;
          if (down && padPrimed && !padDown.has(id)) skip = true;
          if (down) padDown.add(id);
          else padDown.delete(id);
        }
      }
      padPrimed = true;
      return skip;
    };

    // Every sound the film plays is rendered before its first frame (the game starts on them while the result is
    // read, so this is usually done already): rendered on its cue, in a frame, the sea, the wind and the sail
    // stalled the opening shot by half a second.
    const sounds = live.current.onPrepare?.(voyageSounds(to, hasStone));
    import("../../engine/voyage/voyage-scene").then(async ({ VoyageScene }) => {
      if (cancelled || !host.current) return;
      try {
        let stuck = (_: Error) => {};
        const timeout = new Promise<never>((_, reject) => { stuck = reject; });
        const started = performance.now();
        const progress = () => {
          clearTimeout(deadline);
          const wait = Math.max(0, Math.min(LOAD_STALL, LOAD_LIMIT - (performance.now() - started)));
          deadline = window.setTimeout(() => stuck(new Error("The voyage took too long to load.")), wait);
        };
        progress();
        world = new VoyageScene(host.current, { from, to, cleared, quality, tier, onProgress: progress });
        // Everything loads and compiles before the first frame is shown: never a half-built ship.
        await Promise.race([Promise.all([world.ready, sounds]), timeout]);
      } catch (error) {
        // Development builds say why the 3D voyage gave way to the painted film.
        if (process.env.NODE_ENV !== "production") console.error("[voyage] could not be built:", error);
        world?.dispose();
        world = null;
        if (!cancelled) live.current.onFail();
        return;
      } finally {
        clearTimeout(deadline);
      }
      if (cancelled || !world) return;
      setReady(true);
      // Development builds expose the voyage, so a browser check can hold it and seek it frame by frame.
      const debug = window as unknown as { farshoreVoyage?: unknown };
      if (process.env.NODE_ENV !== "production") debug.farshoreVoyage = { world, tier, duration, stills, stats: () => world?.stats(), seek: (at: number) => { t = Math.max(0, Math.min(duration, at)); if (stills) { clock = at; settle = Math.max(settle, 8); } }, hold: (on: boolean) => { held = on; }, time: () => t };
      if (stills && host.current) redraw.observe(host.current);
      const play = (sound: SoundName) => {
        for (const cue of cues) if (cue.sound === sound) { live.current.onSound(cue.sound, cue.gain, cue.pan); return; }
      };
      // The words' light and how much of them is uncovered, set on the box that holds them (farshore-mythic.css).
      let lit = "";
      const light = (at: number, reach: number) => {
        const next = `${at.toFixed(3)} ${reach.toFixed(3)}`;
        if (next === lit || !words.current) return;
        lit = next;
        words.current.style.setProperty("--light", at.toFixed(3));
        words.current.style.setProperty("--reach", reach.toFixed(3));
      };
      // One tableau at a time: draw it, then stop drawing until the next (a still picture moves nothing).
      const tickStill = (plan: NonNullable<typeof stills>, dt: number) => {
        if (!held && !document.hidden) clock = Math.min(plan.length, clock + dt);
        const at = tableauAt(clock, plan);
        t = at.time;
        if (at.index !== showing) {
          showing = at.index;
          settle = 8;
          if (at.index === 0) { play("sea"); play("wind"); play("rain"); }
          const caption = captionAt(captions.current, at.time);
          if (caption?.story && hasStone) { play("relic"); play("ting"); }
        }
        if (settle > 0) { world!.render(at.time); settle--; }
        const next = captionAt(captions.current, at.time);
        if (next !== shown) { shown = next; setCaption(next); }
        const lineNow = at.time >= narration[0] && at.time < narration[1];
        if (lineNow !== lineShown) { lineShown = lineNow; setLine(lineNow); }
        light(1, 1);
        if (fade.current) fade.current.style.opacity = String(at.black);
        return clock < plan.length;
      };
      const tick = (now: number) => {
        if (!world || finished.current) return;
        // At most a tenth of a second per frame: a hidden tab or a stall pauses the voyage rather than skipping it.
        const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
        if (last && !held && document.visibilityState === "visible" && !stills) frames.push(now - last);
        last = now;
        if (stills) {
          let running = false;
          try {
            running = tickStill(stills, dt);
          } catch (error) {
            if (process.env.NODE_ENV !== "production") console.error("[voyage] frame failed:", error);
            live.current.onFail();
            return;
          }
          if (pad() || !running) { finish(); return; }
          frame = requestAnimationFrame(tick);
          return;
        }
        const before = t;
        if (!held && !document.hidden) t = Math.min(duration, t + dt);
        try {
          world.render(t);
        } catch (error) {
          if (process.env.NODE_ENV !== "production") console.error("[voyage] frame failed:", error);
          live.current.onFail();
          return;
        }
        for (const cue of cuesBetween(cues, before, t)) {
          const spatial = cue.emitter ? world.soundPosition(cue.emitter) : undefined;
          live.current.onSound(cue.sound, cue.gain, spatial?.pan ?? cue.pan, spatial?.distance);
        }
        const next = captionAt(captions.current, t);
        if (next !== shown) { shown = next; setCaption(next); }
        const lineNow = t >= narration[0] && t < narration[1];
        if (lineNow !== lineShown) { lineShown = lineNow; setLine(lineNow); }
        const [from, until] = next ? [next.from, next.to] : lineNow ? narration : [0, 0];
        light(until ? wordsLight(t, from, until, duration) : 0, until ? wordsReach(t, from) : 0);
        if (fade.current) fade.current.style.opacity = String(voyageFade(t, to));
        if (pad()) { finish(); return; }
        if (t >= duration) { finish(); return; }
        frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    }).catch(() => { if (!cancelled) live.current.onFail(); });

    // If the scene is slow to build, say so rather than show a black screen.
    const slow = window.setTimeout(() => setLate(true), 1200);
    return () => {
      cancelled = true;
      clearTimeout(slow);
      clearTimeout(deadline);
      cancelAnimationFrame(frame);
      redraw.disconnect();
      if (process.env.NODE_ENV !== "production") delete (window as unknown as { farshoreVoyage?: unknown }).farshoreVoyage;
      // A crossing that ran slow here sails the next one a tier lower (the player's setting stays the ceiling).
      const next = noteFrameTimes(tier, frames);
      if (next !== tier) { try { localStorage.setItem(TIER_KEY, next); } catch { /* Storage is optional. */ } }
      world?.dispose();
      world = null;
    };
    // `cleared` is read once: the voyage shows the ship as she sailed.
  }, [from, to, quality, hasStone, still]);

  const skipLabel = preview ? "End the preview" : "Skip the voyage and open the briefing";

  return (
    <main className="fs-mythic fs-voyage" data-kind="voyage" data-ready={ready || undefined} data-still={still || undefined} tabIndex={-1} aria-labelledby="fs-voyage-title" ref={headingRef}>
      <div ref={host} className="fs-mythic-stage" aria-hidden="true" />
      <div className="fs-voyage-edge" aria-hidden="true" />
      <span className="fs-letterbox fs-letterbox-top fs-mythic-bar" aria-hidden="true" />
      <span className="fs-letterbox fs-letterbox-bottom fs-mythic-bar" aria-hidden="true" />
      {!ready && <p className="fs-mythic-loading fs-voyage-loading" role="status">{late ? `${cap(HERO.ship)} is putting to sea…` : ""}</p>}
      <h1 id="fs-voyage-title" className="sr-only">{cap(HERO.ship)} sails on to {trial.title}</h1>
      <section ref={words} className="fs-voyage-words" aria-live="polite">
        {line && <p className="fs-voyage-tale">{typeset(crossingLines[to])}</p>}
        {caption && <div key={caption.title + caption.eyebrow}>
          {caption.story ? <>
            {/* The prow lantern's ring, laid flat: the stones won in their own colours, the newest catching. */}
            <p className="fs-voyage-fact">
              <span className="fs-voyage-stones" aria-hidden="true">
                {STORY_ORDER.map(id => <i key={id} data-stone={id === from ? "new" : cleared.includes(id) ? "won" : undefined} style={{ "--stone": STONE_COLOURS[id] } as CSSProperties} />)}
              </span>
              {caption.eyebrow}
            </p>
            <p className="fs-voyage-tale">{typeset(caption.line ?? "")}</p>
          </> : caption.chapter ? <>
            <p className="fs-voyage-astern">{typeset(caption.title)}</p>
            <p className="fs-voyage-fact">{caption.eyebrow}</p>
          </> : <>
            <h2 className="fs-voyage-island">{typeset(caption.title)}</h2>
            <p className="fs-voyage-fact">{caption.eyebrow}, {caption.line?.toLowerCase()}</p>
          </>}
        </div>}
      </section>
      <div ref={fade} className="fs-mythic-flash" data-kind="journey" aria-hidden="true" />
      <button className="fs-crossing-skip fs-mythic-skip fs-voyage-skip" onClick={finish} aria-label={skipLabel}>
        Skip <SkipForward size={14} aria-hidden="true" />
      </button>
    </main>
  );
}
