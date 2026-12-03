"use client";
import { useEffect, useRef, useState } from "react";
import { demoWant, newDemoMemory, type DemoMemory } from "../../lib/arcade/demo-bots";
import { keyLabel, shotFor, type TutorialBeat } from "../../lib/arcade/tutorial";
import { shotStyle, type Press } from "./tutorial-film";

/**
 * What the Rescue Race and the Lotus Hunt need to play the narrated "How to
 * play" film (tutorial-film.tsx) over a demonstration they run themselves, as
 * ArcadeRound does for a trial: the line on screen (and so the camera's
 * shot), the demonstration's latest key and the player's own, the slow motion
 * and camera push when a move is first shown, the skip on Enter and Escape,
 * and the demonstration's memory, which carries the control the narration is
 * asking for into a fresh demonstration.
 */
export function useExhibitionFilm(active: boolean, beats: TutorialBeat[], end: () => void) {
  const [beat, setBeat] = useState(-1);
  const [press, setPress] = useState<Press | null>(null);
  const [tried, setTried] = useState<{ label: string; at: number } | null>(null);
  const [focusAt, setFocusAt] = useState(0);
  const slowAt = useRef(-1e9), skip = useRef<(() => void) | null>(null), want = useRef<string | null>(null);
  const mem = useRef<DemoMemory>(newDemoMemory());
  const ending = useRef(end);
  ending.current = end;

  // Enter or Escape skips (through the film, which closes to black first); a key the film shows goes down when the player tries it.
  useEffect(() => {
    if (!active) return;
    const key = (e: KeyboardEvent) => {
      if (document.querySelector(".a-modal")) return;
      const onButton = !!(e.target as HTMLElement | null)?.closest?.("button");
      if (e.key === "Escape" || (e.key === "Enter" && !onButton)) {
        e.preventDefault();
        if (!e.repeat) (skip.current ?? ending.current)();
        return;
      }
      const label = keyLabel(e.key);
      if (!label || onButton) return;
      // Tab still moves focus to Skip; the other keys would scroll or click.
      if (e.key !== "Tab") e.preventDefault();
      if (!e.repeat) setTried({ label, at: performance.now() });
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [active]);

  function emphasize() {
    const at = performance.now();
    slowAt.current = at;
    setFocusAt(at);
    window.setTimeout(() => setFocusAt(f => (f === at ? 0 : f)), 1200);
  }

  return {
    beat,
    press,
    tried,
    mem,
    /** A fresh film: the title again, nothing pressed, nothing asked. */
    reset() {
      setBeat(-1);
      setPress(null);
      setTried(null);
      setFocusAt(0);
      slowAt.current = -1e9;
      want.current = null;
      mem.current = newDemoMemory();
    },
    /** A fresh demonstration's memory, still asked for the control the bard is describing. */
    freshMemory() {
      mem.current = newDemoMemory();
      if (want.current) demoWant(mem.current, want.current);
    },
    /** The demonstration pressed a key. */
    pressed(control: string, key: string | null, at: number) {
      setPress({ id: control, key, at });
    },
    /** Slow motion after a shown move: a third of the speed for 0.65 s, easing back over half a second. */
    speed(now: number) {
      const since = now - slowAt.current;
      return since < 650 ? 0.3 : since < 1150 ? 0.3 + 0.7 * ((since - 650) / 500) : 1;
    },
    /** The film's own props for the round's side of it. */
    props: {
      onEmphasis: emphasize,
      onLine: (control: string | null) => {
        want.current = control;
        demoWant(mem.current, control);
      },
      onBeat: setBeat,
      skipRef: skip,
    },
    /** The camera on what the demonstration plays in: this line's shot, the push while a move is shown. */
    camera(still: boolean) {
      return {
        "data-film": "",
        "data-film-still": still ? "" : undefined,
        "data-focus": focusAt ? "" : undefined,
        style: shotStyle(shotFor(beat, beats)),
      };
    },
  };
}
