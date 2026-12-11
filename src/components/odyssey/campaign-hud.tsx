"use client";
// The Odyssey's heads-up display, on the same glass as the open world. It
// reads two stores (the campaign's story state and the world's body state:
// stamina, the interaction prompt, the place) and decides nothing.
//
// In play: health and stamina, the one current objective, the crew count, a
// boss or foe bar, the crewman to protect, one tutorial key at a time, the
// interaction prompt, subtitles, notices and the save mark. In a film: the
// letterbox, the subtitles and the skip hint only. Over everything: the fade,
// title cards, the helm gauge, the fall and the chapter's end.

import { useEffect, useState } from "react";
import { Anchor, Check, Compass, Map as MapIcon, Mouse, RotateCcw, Shield, Users } from "lucide-react";
import type { WorldSnapshot } from "../../engine/world/core/world-store";
import type { InputManager } from "../../systems/input/manager";
import { keysFor } from "../../systems/input/bindings";
import { profiles, type Action } from "../../systems/input/profiles";
import { useBindings } from "../../systems/input/use-input";
import { Keycap } from "../hud/keycap";
import type { CampaignSnapshot, ChapterEnd, JourneyMapView, TutorialPrompt } from "../../campaign/campaign-store";

/** The key bound to an Odyssey action (the player's own binding first). */
export function OdysseyKey({ input, action, small }: { input?: InputManager; action: Action; small?: boolean }) {
  const bindings = useBindings();
  const control = profiles.odyssey.controls.find(c => c.action === action);
  const code = control ? keysFor("odyssey", control, bindings)[0] : undefined;
  if (!code) return null;
  return <Keycap input={input} code={code} small={small} />;
}

function Bar({ value, max, kind, label }: { value: number; max: number; kind: "health" | "stamina" | "boss" | "foe" | "ward"; label: string }) {
  const f = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  // The trailing bar follows a moment later: a hit reads as a chunk taken, not a jump.
  // Rising, it keeps up during render (a bar that fills every frame, the helm or stamina, would
  // otherwise set state from an effect on every frame); only the fall waits, on a timer.
  const [trail, setTrail] = useState(f);
  if (f > trail) setTrail(f);
  useEffect(() => {
    if (f >= trail) return;
    const t = window.setTimeout(() => setTrail(f), 420);
    return () => window.clearTimeout(t);
  }, [f, trail]);
  return (
    <div className="od-bar" data-kind={kind} data-low={kind === "health" && f < 0.3 ? "" : undefined} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={Math.round(max)} aria-valuenow={Math.round(value)}>
      <i className="od-bar-trail" style={{ transform: `scaleX(${trail})` }} />
      <i className="od-bar-fill" style={{ transform: `scaleX(${f})` }} />
    </div>
  );
}

function Vitals({ c, w }: { c: CampaignSnapshot; w: WorldSnapshot }) {
  return (
    <section className="od-vitals ow-glass" aria-label="Health and stamina">
      <div className="od-vital">
        <span className="od-vital-label">Health</span>
        <Bar value={c.health} max={c.maxHealth} kind="health" label="Health" />
      </div>
      {w.stamina !== null && (
        <div className="od-vital" data-exhausted={w.staminaExhausted || undefined}>
          <span className="od-vital-label">Stamina</span>
          <Bar value={w.stamina} max={1} kind="stamina" label="Stamina" />
        </div>
      )}
      {c.armed && <Shield className="od-armed" size={15} aria-label="Sword and shield ready" />}
    </section>
  );
}

function Objective({ c }: { c: CampaignSnapshot }) {
  const o = c.objective;
  return (
    <section className="od-objective" aria-live="polite" aria-label="Objective">
      {o && (
        <div key={o.id} className="od-objective-card ow-glass">
          <p className="od-kicker"><Compass size={12} aria-hidden="true" /> Objective</p>
          <h2>{o.label}</h2>
          {o.hint && <p className="od-hint">{o.hint}</p>}
        </div>
      )}
      <p className="od-crew ow-glass" aria-label={`Crew rescued: ${c.crew.rescued} of ${c.crew.total}`}>
        <Users size={13} aria-hidden="true" /> Crew rescued: <b>{c.crew.rescued} / {c.crew.total}</b>
      </p>
    </section>
  );
}

function Foes({ c }: { c: CampaignSnapshot }) {
  if (c.boss) {
    const b = c.boss;
    return (
      <section className="od-boss" data-vulnerable={b.vulnerable || undefined} aria-label={`${b.name}, ${b.title}`}>
        <header>
          <h2>{b.name}</h2>
          <span>{b.title}</span>
        </header>
        <Bar value={b.health} max={b.max} kind="boss" label={`${b.name} health`} />
        <p className="od-boss-phase" aria-hidden="true">{b.vulnerable ? "Winded: strike now" : b.phase > 1 ? "Unbound" : " "}</p>
      </section>
    );
  }
  if (!c.foe) return null;
  return (
    <section className="od-foe" aria-label={c.foe.name}>
      <span>{c.foe.name}</span>
      <Bar value={c.foe.health} max={c.foe.max} kind="foe" label={`${c.foe.name} health`} />
    </section>
  );
}

function Ward({ c }: { c: CampaignSnapshot }) {
  if (!c.ward) return null;
  return (
    <section className="od-ward ow-glass" aria-label={`Protect ${c.ward.name}`}>
      <span><Shield size={12} aria-hidden="true" /> Protect {c.ward.name}</span>
      <Bar value={c.ward.health} max={c.ward.max} kind="ward" label={`${c.ward.name} health`} />
    </section>
  );
}

function Tutorial({ t, input }: { t: TutorialPrompt; input?: InputManager }) {
  return (
    <aside key={t.at} className="od-tutorial ow-glass" role="status" aria-live="polite">
      <div className="od-tutorial-keys">
        {t.actions.map(a => <OdysseyKey key={a} input={input} action={a} />)}
        {t.mouse && (
          <span className="od-mouse" data-button={t.mouse}>
            <Mouse size={22} strokeWidth={1.4} aria-hidden="true" />
            <small>{t.mouse === "left" ? "Left" : t.mouse === "right" ? "Right" : "Move"}</small>
          </span>
        )}
      </div>
      <p>{t.text}</p>
    </aside>
  );
}

function Prompt({ w, input }: { w: WorldSnapshot; input?: InputManager }) {
  const p = w.prompt;
  if (!p) return null;
  return (
    <div className="od-prompt ow-glass" role="status" data-blocked={p.blocked ? "" : undefined}>
      <OdysseyKey input={input} action="interact" />
      <span>{p.label}</span>
      {p.blocked && <small>{p.blocked}</small>}
    </div>
  );
}

function Subtitle({ c }: { c: CampaignSnapshot }) {
  const s = c.subtitle;
  return (
    <div className="od-subtitle" aria-live="polite">
      {s && (
        <p key={s.at}>
          {s.speaker && <b>{s.speaker}</b>}
          <span>{s.text}</span>
        </p>
      )}
    </div>
  );
}

function Notice({ c }: { c: CampaignSnapshot }) {
  const [shown, setShown] = useState<number | null>(null);
  const at = c.notice?.at ?? 0;
  useEffect(() => {
    if (!at) return;
    setShown(at);
    const t = window.setTimeout(() => setShown(null), 2800);
    return () => window.clearTimeout(t);
  }, [at]);
  if (!c.notice || shown !== at) return null;
  return <p key={at} className="od-notice ow-glass" role="status"><Check size={13} aria-hidden="true" /> {c.notice.text}</p>;
}

function PlaceTitle({ w }: { w: WorldSnapshot }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!w.locationFresh) return;
    setShown(w.locationFresh);
    const t = window.setTimeout(() => setShown(0), 4200);
    return () => window.clearTimeout(t);
  }, [w.locationFresh]);
  const loc = w.location;
  if (!loc || !shown) return null;
  return (
    <div key={shown} className="ow-place-title od-place" aria-hidden="true">
      <span className="ow-place-rule" />
      <h2>{loc.name}</h2>
      <p>{loc.epithet}</p>
      <span className="ow-place-rule" />
    </div>
  );
}

function Helm({ c, input }: { c: CampaignSnapshot; input?: InputManager }) {
  const h = c.helm;
  if (!h) return null;
  const x = Math.max(-1, Math.min(1, h.balance));
  return (
    <section className="od-helm" data-warning={h.warning || undefined} aria-label="The helm">
      <p className="od-kicker">Hold the helm</p>
      <div className="od-helm-track" role="meter" aria-label="Bow against the waves" aria-valuemin={-100} aria-valuemax={100} aria-valuenow={Math.round(x * 100)}>
        <i className="od-helm-band" />
        <i className="od-helm-mark" style={{ left: `${50 + x * 50}%` }} />
      </div>
      <div className="od-helm-keys">
        <OdysseyKey input={input} action="left" small /> <span>steer</span> <OdysseyKey input={input} action="right" small />
      </div>
      <Bar value={h.held} max={h.need} kind="stamina" label="Held steady" />
    </section>
  );
}

function TitleCardView({ c }: { c: CampaignSnapshot }) {
  const t = c.title;
  if (!t) return null;
  return (
    <div key={t.at} className="od-title" role="heading" aria-level={1}>
      <p className="od-title-numeral">{t.numeral}</p>
      <span className="ow-place-rule" />
      <h1>{t.title}</h1>
      {t.line && <p className="od-title-line">{t.line}</p>}
    </div>
  );
}

/** The crossing: the route across a sea chart, the boat moving along it. */
function JourneyMap({ m }: { m: JourneyMapView }) {
  const p = Math.max(0, Math.min(1, m.progress));
  // A curve from the shore (east) to the lotus island (west), with a ship on it.
  const at = (t: number) => {
    const u = 1 - t;
    const x = u * u * 800 + 2 * u * t * 470 + t * t * 160;
    const y = u * u * 330 + 2 * u * t * 120 + t * t * 270;
    return [x, y] as const;
  };
  const [sx, sy] = at(p);
  return (
    <div className="od-journey" role="img" aria-label={`Sailing from ${m.from} to ${m.to}`}>
      <svg viewBox="0 0 960 440" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        <defs>
          <radialGradient id="od-sea" cx="50%" cy="50%" r="70%">
            <stop offset="0" stopColor="#1d3a49" />
            <stop offset="1" stopColor="#070d12" />
          </radialGradient>
        </defs>
        <rect width="960" height="440" fill="url(#od-sea)" />
        {Array.from({ length: 9 }, (_, i) => <path key={i} d={`M0 ${48 + i * 44} Q 240 ${36 + i * 44} 480 ${48 + i * 44} T 960 ${48 + i * 44}`} className="od-journey-wave" />)}
        <path d="M800 330 Q 470 120 160 270" className="od-journey-route" />
        <path d="M800 330 Q 470 120 160 270" className="od-journey-done" pathLength={1} style={{ strokeDasharray: `${p} 1` }} />
        <g className="od-journey-isle" transform="translate(808 344)"><ellipse rx="44" ry="15" /><text y="40">{m.from}</text></g>
        <g className="od-journey-isle" data-next="" transform="translate(150 282)"><ellipse rx="54" ry="18" /><text y="44">{m.to}</text></g>
        <g transform={`translate(${sx} ${sy})`} className="od-journey-ship"><path d="M-12 2 L12 2 L7 8 L-7 8 Z M0 2 L0 -16 L9 -2 Z" /></g>
      </svg>
      <p className="od-kicker"><MapIcon size={12} aria-hidden="true" /> The journey home</p>
    </div>
  );
}

function ChapterEndCard({ e, onMenu, onChapters, onProgress }: { e: ChapterEnd; onMenu: () => void; onChapters: () => void; onProgress: () => void }) {
  const minutes = Math.floor(e.seconds / 60);
  const seconds = e.seconds % 60;
  return (
    <div className="od-end-wrap">
      <section className="od-end ow-glass" role="dialog" aria-modal="true" aria-labelledby="od-end-title">
        <p className="od-kicker"><Anchor size={12} aria-hidden="true" /> Chapter complete</p>
        <h2 id="od-end-title">{e.title}</h2>
        <dl className="od-end-stats">
          <div><dt>Crew rescued</dt><dd>{e.crew} / 3</dd></div>
          <div><dt>Time on the shore</dt><dd>{minutes}:{String(seconds).padStart(2, "0")}</dd></div>
        </dl>
        {e.next && (
          <div className="od-end-next">
            <p className="od-title-numeral">Next · {e.next.numeral}</p>
            <h3>{e.next.title}</h3>
            <p>{e.next.line}</p>
            <p className="od-note">This chapter is still being charted. Your journey is saved here, and it will continue from this point when the chapter is built.</p>
          </div>
        )}
        <nav className="od-end-actions">
          <button type="button" className="ow-button" onClick={onMenu} autoFocus>Return to the main menu</button>
          <button type="button" className="ow-button ow-button-quiet" onClick={onProgress}>Journey Progress</button>
          <button type="button" className="ow-button ow-button-quiet" onClick={onChapters}><RotateCcw size={14} aria-hidden="true" /> Chapter Select</button>
        </nav>
      </section>
    </div>
  );
}

function SaveMark({ state }: { state: CampaignSnapshot["save"] }) {
  if (state === "idle") return null;
  return <p className="od-save" data-state={state} role="status">{state === "saving" ? "Saving…" : state === "saved" ? "Journey saved" : "Could not save"}</p>;
}

function Hurt({ at, still }: { at: number; still: boolean }) {
  if (!at || still) return null;
  return <i key={at} className="od-hurt" aria-hidden="true" />;
}

export function CampaignHud({ c, w, input, still, onMenu, onChapters, onProgress }: {
  c: CampaignSnapshot;
  w: WorldSnapshot;
  input?: InputManager;
  still: boolean;
  onMenu: () => void;
  onChapters: () => void;
  onProgress: () => void;
}) {
  const playing = w.phase === "playing";
  const inPlay = playing && !c.cinematic && !c.chapterEnd && !c.journeyMap;
  return (
    <div className="od-hud" data-cinematic={c.cinematic || undefined} data-still={still || undefined}>
      <i className="od-letterbox" data-edge="top" aria-hidden="true" />
      <i className="od-letterbox" data-edge="bottom" aria-hidden="true" />
      {inPlay && (
        <>
          <Objective c={c} />
          <Vitals c={c} w={w} />
          <Foes c={c} />
          <Ward c={c} />
          {c.tutorial && <Tutorial t={c.tutorial} input={input} />}
          <div className="od-centre">{!c.defeated && <Prompt w={w} input={input} />}</div>
          <PlaceTitle w={w} />
          <Notice c={c} />
          {!w.pointerLocked && !c.defeated && <p className="ow-lock-hint">Click to look around</p>}
        </>
      )}
      <Hurt at={c.hurtAt} still={still} />
      <Subtitle c={c} />
      <Helm c={c} input={input} />
      {c.cinematic && c.skippable && !c.journeyMap && !c.chapterEnd && (
        <p className="od-skip" data-armed={c.skipArmed || undefined}>
          <kbd>Esc</kbd> {c.skipArmed ? "Press again to skip" : "Skip"}
        </p>
      )}
      <div className="od-fade" style={{ opacity: c.fade }} aria-hidden="true" />
      {c.defeated && (
        <div className="od-fallen" role="alert">
          <h2>You have fallen</h2>
          <p>Returning to the last checkpoint</p>
        </div>
      )}
      {c.journeyMap && <JourneyMap m={c.journeyMap} />}
      <TitleCardView c={c} />
      {c.chapterEnd && <ChapterEndCard e={c.chapterEnd} onMenu={onMenu} onChapters={onChapters} onProgress={onProgress} />}
      <SaveMark state={c.save} />
    </div>
  );
}
