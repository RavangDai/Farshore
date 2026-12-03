/**
 * A trial's narrated "How to play", played before every round and skippable.
 * It opens on black: the letterbox is closed, light draws along its seam and
 * the trial's name rises out of the dark. Then the bars part on a live
 * demonstration (the real engine, played by demo-bots.ts) while the bard talks
 * the player through it, one line at a time (src/lib/arcade/tutorial.ts), and
 * the round's camera takes a shot for each line (shotFor). After "Your turn."
 * the words stand alone in the frame before the bars leave. A skip closes the
 * bars to black, so the cut to the trial's own opening is clean.
 *
 * A line that teaches a control shows its keys in the lower bar, and the key
 * goes down the moment the demonstration presses it. The first press under
 * its line slows the game and pushes the camera in (the round does both), so
 * the move itself can be seen. A line waits for the demonstration to show
 * what it describes, a few seconds at most. Without a voice the subtitles
 * carry the film at a reading pace. A key the player presses goes down too,
 * in their own colour, so trying the controls is answered.
 */
import { Fragment, useEffect, useRef, useState, type CSSProperties, type MutableRefObject } from "react";
import type { HowToControl } from "../../lib/arcade/how-to";
import { FILM, keyMatches, readingMs, shownControls, teaches, VERB, type Shot, type TutorialBeat } from "../../lib/arcade/tutorial";
import type { NarrationResult } from "../../lib/audio/voyage-audio";

/** The bard's side of the film: speak a line, stop speaking, fetch the lines ahead. */
export type Tutor = { tell: (id: string, onStart?: () => void) => Promise<NarrationResult>; hush: () => void; preload: (ids: string[]) => void };
/** A press: the control, the key (null: the control's keys together), and when. */
export type Press = { id: string; key: string | null; at: number };

/** The film's camera on the demonstration, as the stylesheet's custom properties, with the moment the bars part (when the picture comes into focus). */
export const shotStyle = (shot: Shot) => ({ "--shot-s": String(shot.s), "--shot-x": `${shot.x}%`, "--shot-y": `${shot.y}%`, "--film-part": `${FILM.full.part}ms` }) as CSSProperties;

/** The lyre's string colours, so the Sirens' keys match the strings they strike. */
const STRING_TONE: Record<string, string> = { "string-0": "#ef6259", "string-1": "#5aaaf2", "string-2": "#49c983", "string-3": "#ebbb48" };
/** How long a control the demonstration has not shown yet may hold its line. */
const WAIT_FOR_CONTROL = 6000;
/** Gold dust rising in the dark under the title: across, size, delay, duration, drift. Fixed, so every opening is the same shot. */
const MOTES = Array.from({ length: 18 }, (_, i) => {
  const r = (n: number) => ((Math.sin((i + 1) * 12.9898 * n) * 43758.5453) % 1 + 1) % 1;
  return { x: 8 + r(1) * 84, size: 1.5 + r(2) * 2.6, delay: r(3) * 1.6, time: 2.6 + r(4) * 1.8, drift: (r(5) - 0.5) * 60 };
});

/** The film's acts: the title on black, the demonstration, the "Your turn" card, the bars leaving, and a skip's cut to black. */
type Act = "title" | "film" | "finale" | "out" | "cut";

/** Words (or a title's letters) that rise into place one after another, as the film sets its type. A title's letters keep each word whole, so it wraps only between words. */
function Rise({ text, step, by = "word" }: { text: string; step: number; by?: "word" | "letter" }) {
  let n = 0;
  const part = (content: string, key: number) => (
    <span className="fs-tut-rise" key={key} style={{ "--i": n++, "--step": `${step}ms` } as CSSProperties}>{content}</span>
  );
  return (
    <>
      {text.split(" ").map((word, w) => (
        <Fragment key={w}>
          {w > 0 && " "}
          {by === "word" ? part(word, 0) : <span className="fs-tut-word">{[...word].map((ch, c) => part(ch, c))}</span>}
        </Fragment>
      ))}
    </>
  );
}

export function TutorialFilm({ title, beats, controls, press, tried, tutor, subtitles, still, resuming, onEmphasis, onLine, onBeat, skipRef, onDone }: {
  title: string;
  beats: TutorialBeat[];
  controls: HowToControl[];
  /** The demonstration's latest press. */
  press: Press | null;
  /** The player's latest key, as the keycaps name it. */
  tried: { label: string; at: number } | null;
  tutor?: Tutor;
  /** The player's subtitle setting: a line that is heard follows it; a line that cannot be heard is always shown. */
  subtitles: boolean;
  still: boolean;
  /** Opened from the pause menu: the round continues where it was. */
  resuming: boolean;
  /** The first press of a line's control: the round slows the game and moves the camera in. */
  onEmphasis: () => void;
  /** A line begins: the control it describes, so the demonstration shows it soon (null: none). */
  onLine?: (control: string | null) => void;
  /** The line on screen (-1: the title), so the round can move its camera. */
  onBeat?: (beat: number) => void;
  /** Filled with the film's skip, for the round's Enter and Escape. */
  skipRef?: MutableRefObject<(() => void) | null>;
  onDone: () => void;
}) {
  const [beat, setBeat] = useState(-1);
  const [act, setAct] = useState<Act>("title");
  const time = still ? FILM.still : FILM.full;
  const [voiced, setVoiced] = useState(false);
  const [focus, setFocus] = useState(0);
  // When each keycap last went down, for the demonstration and for the player.
  const [down, setDown] = useState<Record<string, number>>({});
  const [mine, setMine] = useState<Record<string, number>>({});
  const root = useRef<HTMLElement>(null);
  const lineDone = useRef(false), shown = useRef(false), emphasized = useRef(false), moving = useRef(false), beatAt = useRef(0);
  const alive = useRef(true), timers = useRef<number[]>([]);
  const later = (fn: () => void, ms: number) => { timers.current.push(window.setTimeout(() => { if (alive.current) fn(); }, ms)); };
  const done = useRef(onDone);
  done.current = onDone;
  const live = useRef({ beat, still, tutor, onEmphasis, onLine, onBeat });
  live.current = { beat, still, tutor, onEmphasis, onLine, onBeat };
  // Once the film is leaving (finished or skipped), nothing else moves it.
  const leaving = useRef(false);

  // Leaving the film (skipped, finished or the round left) ends the bard's line with it.
  useEffect(() => {
    alive.current = true;
    root.current?.focus({ preventScroll: true });
    return () => { alive.current = false; for (const t of timers.current) clearTimeout(t); live.current.tutor?.hush(); };
  }, []);

  /** Skip: the bard stops, the bars close to black, and the round begins. */
  function skip() {
    if (leaving.current) return;
    leaving.current = true;
    live.current.tutor?.hush();
    setAct("cut");
    later(() => done.current(), time.cut);
  }
  useEffect(() => {
    if (!skipRef) return;
    skipRef.current = skip;
    return () => { skipRef.current = null; };
  });

  /** On to the next line once this one is said and its control has been seen; after the last, "Your turn" holds, then the bars leave. */
  function advance() {
    if (moving.current || leaving.current || !lineDone.current || !shown.current) return;
    moving.current = true;
    const at = live.current.beat;
    later(() => {
      if (leaving.current) return;
      if (at + 1 < beats.length) { setBeat(at + 1); return; }
      leaving.current = true;
      setAct("finale");
      later(() => { setAct("out"); later(() => done.current(), time.out); }, time.finale);
    }, 420);
  }

  useEffect(() => {
    live.current.onBeat?.(beat);
    if (beat < 0) {
      // The title holds on black while the first line is fetched; then the bars part and the bard begins.
      tutor?.preload(beats.map(b => b.id));
      later(() => { if (!leaving.current) setAct("film"); }, time.part);
      later(() => { if (!leaving.current) setBeat(0); }, time.first);
      return;
    }
    const b = beats[beat];
    let current = true;
    lineDone.current = false; shown.current = !b.control; emphasized.current = false; moving.current = false;
    beatAt.current = performance.now();
    setVoiced(false);
    // The lyre's strings are played all through the song; any other control is asked for.
    live.current.onLine?.(b.control === "strings" ? null : b.control);
    const said = () => {
      if (!current || !alive.current) return;
      lineDone.current = true;
      advance();
      if (!shown.current) later(() => { if (current) { shown.current = true; advance(); } }, WAIT_FOR_CONTROL);
    };
    const read = () => later(said, readingMs(b.text));
    if (tutor) void tutor.tell(b.id, () => { if (current && alive.current) setVoiced(true); }).then(result => { if (!current || !alive.current) return; if (result === "refused") read(); else later(said, 300); });
    else read();
    return () => { current = false; };
    // One run per line.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [beat]);

  // The demonstration presses a key: it goes down on screen, and the line's own control counts as shown.
  useEffect(() => {
    if (!press) return;
    const keys = controls.find(c => c.id === press.id)?.keys ?? [];
    const pressed = press.key && keys.some(k => k === press.key) ? [press.key] : keys;
    setDown(old => {
      const next = { ...old };
      // A key held down by a fast hand (the Lotus walk) is shown going down a few times a second, not every step.
      for (const k of pressed) if (!(press.at - (old[`${press.id}:${k}`] ?? -1e9) < 300)) next[`${press.id}:${k}`] = press.at;
      return next;
    });
    const b = live.current.beat >= 0 ? beats[live.current.beat] : null;
    if (!b || !teaches(b, press.id) || press.at < beatAt.current) return;
    if (!emphasized.current) {
      emphasized.current = true;
      live.current.onEmphasis();
      setFocus(press.at);
      later(() => setFocus(0), 1300);
    }
    shown.current = true;
    advance();
    // A press is handled once, when it arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [press]);

  // The player tries a key: if the line shows it, it goes down in the player's colour.
  useEffect(() => {
    if (!tried) return;
    setMine(old => ({ ...old, [tried.label]: tried.at }));
  }, [tried]);

  // The line and its keys are on screen while the film runs; "Your turn" and a skip clear them.
  const b = beat >= 0 && beat < beats.length && act === "film" ? beats[beat] : null;
  const caps = b ? shownControls(b, controls) : [];
  const wasd = caps.length === 1 && caps[0].keys.join("") === "WASD";
  const over = act === "finale" || act === "out";
  return (
    <section
      ref={root}
      tabIndex={-1}
      className="fs-tut"
      aria-label={`How to play: ${title}`}
      data-act={act}
      data-focus={focus ? "" : undefined}
      data-still={still || undefined}
    >
      <div className="fs-tut-vignette" aria-hidden="true" />
      <div className="fs-tut-grain" aria-hidden="true" />
      {act === "film" && <div className="fs-tut-flash" aria-hidden="true" />}
      <div className="fs-tut-bar fs-tut-top">
        <header className="fs-tut-head">
          <p className="fs-tut-name"><em>How to play</em><span>{title}</span></p>
          <ol className="fs-tut-beats" aria-hidden="true">
            {beats.map((x, i) => <li key={x.id} data-state={i < beat || over ? "done" : i === beat ? "now" : undefined} />)}
          </ol>
        </header>
      </div>
      {beat < 0 && act !== "cut" && (
        <div className="fs-tut-title" aria-hidden="true">
          {!still && (
            <div className="fs-tut-motes">
              {MOTES.map((m, i) => <i key={i} style={{ left: `${m.x}%`, width: m.size, height: m.size, animationDelay: `${m.delay}s`, animationDuration: `${m.time}s`, "--drift": `${m.drift}px` } as CSSProperties} />)}
            </div>
          )}
          <em><Rise text="How to play" step={40} by="letter" /></em>
          <i className="fs-tut-seam" />
          <b><Rise text={title} step={55} by="letter" /></b>
        </div>
      )}
      {over && (
        <div className="fs-tut-finale" aria-hidden="true">
          <i className="fs-tut-flare" />
          <b><Rise text="Your turn" step={60} by="letter" /></b>
        </div>
      )}
      <button className="fs-tut-skip" onClick={skip}>
        {resuming ? "Back to the trial" : "Skip"} <kbd>Enter</kbd>
      </button>
      <div className="fs-tut-bar fs-tut-low">
        {b && <i className="fs-tut-sweep" key={`sweep:${b.id}`} aria-hidden="true" />}
        <footer className="fs-tut-foot" data-keys={caps.length ? "" : undefined}>
          {caps.length > 0 && (
            <div className="fs-tut-keys" key={`keys:${b!.id}`} data-layout={wasd ? "wasd" : undefined} aria-hidden="true">
              {caps.map(c => (
                <div className="fs-tut-group" key={c.id} style={STRING_TONE[c.id] ? ({ "--tone": STRING_TONE[c.id] } as CSSProperties) : undefined} data-tone={STRING_TONE[c.id] ? "" : undefined}>
                  <span className="fs-tut-caps">
                    {c.keys.map(k => {
                      const at = down[`${c.id}:${k}`], you = Object.entries(mine).filter(([label]) => keyMatches(k, label)).reduce((m, [, t]) => Math.max(m, t), 0);
                      // Remounting the key on each new press replays its press.
                      const fresh = (t: number | undefined) => !!t && t >= beatAt.current;
                      return (
                        <kbd
                          key={`${k}:${fresh(at) ? at : 0}:${fresh(you) ? you : 0}`}
                          data-key={k}
                          data-wide={k.length > 2 || undefined}
                          data-down={fresh(at) && (!fresh(you) || at! >= you) ? "" : undefined}
                          data-you={fresh(you) && (!fresh(at) || you > at!) ? "" : undefined}
                        >{k}</kbd>
                      );
                    })}
                  </span>
                  <small>{VERB[c.id]}</small>
                </div>
              ))}
            </div>
          )}
          {b && (
            <p className="fs-tut-line" key={`line:${b.id}`} aria-live="polite" data-quiet={(voiced && !subtitles) || undefined}><Rise text={b.text} step={45} /></p>
          )}
        </footer>
      </div>
    </section>
  );
}
