"use client";
import gsap from "gsap";
import { ArrowLeft } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import type { ArcadeSave } from "../../lib/arcade/arcade";
import type { Quality } from "../../lib/cinema/quality";
import { OracleSilence, consult, STAGE_WORDS, type OracleStage } from "../../lib/delphi/client";
import { analyse, asksForProphecy, buildOracleContext, suggestions, trialNamed, type OracleKind } from "../../lib/delphi/context";
import { evidenceFor } from "../../lib/delphi/analysis";
import type { OracleMemory } from "../../lib/delphi/memory";
import type { Prophecy } from "../../lib/delphi/types";
import type { SoundName } from "../../lib/audio/sounds";
import type { SayOptions } from "../../lib/speech/voice";
import { LaurelBranch } from "../cinema/icons";
import { RitualDial, SprigRule } from "./ornaments";
import { OracleConversation, type LiveAnswer, type OracleState } from "./oracle-conversation";
import { OracleTemple } from "./oracle-temple";
import { OracleVoiceControls } from "./oracle-voice-controls";
import { ProphecyJournal } from "./prophecy-journal";
import { ProphecyReveal } from "./prophecy-card";
import { GlassButton, GlassLayers } from "../glass/liquid";

/**
 * The Oracle of Delphi: the temple, the conversation, the prophecies and the
 * journal, and the one place that turns a question into a consultation. Every
 * stage shown comes from the consultation itself; every answer is kept in
 * memory the moment it is complete.
 */

type Props = {
  save: ArcadeSave;
  memory: OracleMemory;
  player: { name: string | null; signedIn: boolean };
  quality: Quality;
  still: boolean;
  /** The AI service's real state, as the rest of the game sees it. */
  model: { status: "checking" | "online" | "offline"; message: string; name: string | null };
  voiceOn: boolean;
  speaking: boolean;
  subtitles: boolean;
  corner: ReactNode;
  headingRef: RefObject<HTMLElement | null>;
  onSpeak: (text: string, options?: SayOptions) => void;
  onSilence: () => void;
  onVoice: (on: boolean) => void;
  onSubtitles: (on: boolean) => void;
  onSound: (cues: { sound: SoundName; gain?: number; rate?: number; delay?: number }[]) => void;
  /** The consultation's stage, or null when she is not consulting: the temple's music gathers while she thinks. */
  onStage?: (stage: OracleStage | null) => void;
  /** Her first words arrive ("message"), or a prophecy is revealed ("prophecy"). */
  onMusic?: (moment: "message" | "prophecy") => void;
  onLeave: () => void;
  onMenu: () => void;
  onCheck: () => void;
  onSettings: () => void;
};

const STAGE_INDEX: Record<OracleStage, 1 | 2 | 3> = { consulting: 1, interpreting: 2, revealing: 3 };
/** The same visit does not earn a second greeting unless something has happened since the last one. */
const GREET_AGAIN_MS = 12 * 60_000;
type Pending = { kind: OracleKind; question: string };

export function OracleOfDelphi(p: Props) {
  const { memory, save, still } = p;
  const data = useSyncExternalStore(memory.subscribe, memory.snapshot, memory.snapshot);
  const [stage, setStage] = useState<OracleStage | null>(null), [live, setLive] = useState<LiveAnswer | null>(null), [holding, setHolding] = useState<string | null>(null);
  const [error, setError] = useState<{ text: string; retry: boolean } | null>(null), [card, setCard] = useState<{ prophecy: Prophecy; saved: boolean } | null>(null);
  const [journal, setJournal] = useState(false), [expanded, setExpanded] = useState(false), [open, setOpen] = useState(false), [skipped, setSkipped] = useState(false), [naming, setNaming] = useState(false), [subtitle, setSubtitle] = useState("");
  // The first arrival is a scene of its own; later ones are brief.
  const [entrance] = useState<"full" | "brief">(() => (memory.snapshot().prefs.introSeen ? "brief" : "full"));
  // "Since you last came" is measured from the visit before this one, fixed as the player walks in.
  const [arrivedAt] = useState(() => Date.now());
  const [greeting, setGreeting] = useState(false);
  const request = useRef<AbortController | null>(null), pending = useRef<Pending | null>(null), timer = useRef<ReturnType<typeof setTimeout> | null>(null), greeted = useRef(false), root = useRef<HTMLElement>(null);
  const entered = useRef(false), input = useRef<HTMLTextAreaElement | null>(null), origin = useRef({ x: 62, y: 82 }), props = useRef(p);
  props.current = p;

  const a = useMemo(() => analyse(save, data, arrivedAt), [save, data, arrivedAt]);
  useEffect(() => { props.current.onStage?.(stage); }, [stage]);
  useEffect(() => () => props.current.onStage?.(null), []);
  const testMode = !!p.model.name && /mock-ai/.test(p.model.name);
  const state: OracleState = p.model.status === "online" ? { status: "ready", testMode } : p.model.status === "checking" ? { status: "checking" } : { status: "silent", message: p.model.message };
  const speakAloud = data.prefs.speak && p.voiceOn;

  useEffect(() => {
    // Development mounts twice; a visit is still one visit.
    if (!entered.current) {
      entered.current = true;
      memory.visit();
      memory.settle();
      p.onSound([{ sound: "temple-bowl", gain: 0.9 }, { sound: "vapour", gain: 0.8, delay: 0.9 }]);
    }
    return () => { request.current?.abort(); if (timer.current) clearTimeout(timer.current); props.current.onSilence(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** The gold rises from where the player writes: that point, as a share of the painting. */
  const aim = useCallback(() => {
    const from = input.current?.getBoundingClientRect(), art = root.current?.querySelector(".dl-stage")?.getBoundingClientRect();
    if (from && art && art.width) origin.current = { x: ((from.left + from.width * 0.3 - art.left) / art.width) * 100, y: ((from.top + from.height / 2 - art.top) / art.height) * 100 };
  }, []);

  const say = useCallback((text: string) => {
    if (!memory.snapshot().prefs.speak || !props.current.voiceOn) return;
    props.current.onSpeak(text, { keep: true, onStart: () => setSubtitle(text), onEnd: () => setSubtitle(s => (s === text ? "" : s)) });
  }, [memory]);
  useEffect(() => { if (!p.speaking) setSubtitle(""); }, [p.speaking]);

  /** One consultation, from the question to the last word. */
  const consultOracle = useCallback(async ({ kind, question }: Pending) => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    pending.current = { kind, question };
    const latest = props.current;
    setError(null); setLive(null); setHolding(null);
    if (timer.current) clearTimeout(timer.current);
    latest.onSilence();
    aim();
    // The record is being read from this moment: that is what the first stage says.
    setStage("consulting"); setGreeting(kind === "greeting");
    latest.onSound(kind === "greeting" ? [{ sound: "vapour", gain: 0.5 }] : [{ sound: "vapour", gain: 0.85 }, { sound: "temple-bowl", gain: 0.34, rate: 1.12, delay: 0.15 }]);
    const { request: body, focus, conditions } = buildOracleContext({ kind, question, save: latest.save, memory: memory.snapshot(), player: latest.player, now: arrivedAt });
    const sentences: string[] = [];
    let first = 0, spokenWords = 0, offered: Prophecy | null = null;
    try {
      const done = await consult(body, event => {
        if (controller.signal.aborted) return;
        if (event.type === "stage") setStage(event.stage);
        else if (event.type === "sentence") {
          if (!first) latest.onMusic?.("message");
          first ||= performance.now();
          spokenWords += event.text.split(/\s+/).length;
          sentences.push(event.text);
          setLive({ kind: kind === "greeting" ? "greeting" : "answer", sentences: [...sentences] });
          say(event.text);
        } else if (event.type === "prophecy") {
          const s = event.prophecy;
          offered = { id: `p-${crypto.randomUUID()}`, at: Date.now(), trial: s.trial, title: s.title, text: s.text, advice: s.advice, evidence: s.evidence, condition: conditions.find(c => c.id === s.sign) ?? null, model: "" };
        }
      }, controller.signal);
      if (controller.signal.aborted) return;
      setStage(null);
      const mock = done.mock ? { mock: true } : {};
      if (kind === "prophecy" && offered) {
        const prophecy: Prophecy = { ...(offered as Prophecy), model: done.model, ...mock };
        memory.addTurn({ role: "oracle", kind: "prophecy", text: `${prophecy.title}. ${prophecy.text}`, ...(focus ? { trial: focus } : {}), evidence: prophecy.evidence, model: done.model, ...mock });
        returnTo.current = input.current;
        setCard({ prophecy, saved: false });
        say(`${prophecy.text} ${prophecy.advice}`);
      } else {
        const turn = memory.addTurn({ role: "oracle", kind: kind === "greeting" ? "greeting" : "answer", text: sentences.join(" "), ...(focus ? { trial: focus } : {}), ...(done.evidence.length ? { evidence: done.evidence } : {}), model: done.model, ...(done.withheld ? { withheld: done.withheld } : {}), ...(done.sources?.length ? { sources: done.sources } : {}), ...mock });
        // It is remembered now; on screen it finishes surfacing at its own pace before its evidence is offered.
        const left = still ? 0 : Math.max(0, spokenWords * 62 + sentences.length * 180 + 500 - (performance.now() - first));
        setHolding(turn.id);
        timer.current = setTimeout(() => { setLive(null); setHolding(null); }, left);
      }
      pending.current = null;
    } catch (e) {
      // Withdrawn, or another question has taken its place: the screen is no longer this one's to change.
      if (controller.signal.aborted) return;
      setStage(null); setLive(null);
      // What she had already said before the vision broke is kept: it was checked before it was shown.
      if (sentences.length && kind !== "prophecy") memory.addTurn({ role: "oracle", kind: kind === "greeting" ? "greeting" : "answer", text: sentences.join(" "), ...(focus ? { trial: focus } : {}) });
      const silence = e instanceof OracleSilence ? e : new OracleSilence("The Oracle could not be reached. Ask again.");
      setError({ text: silence.message, retry: true });
      if (["unreachable", "no_model", "network", "401"].includes(silence.code)) latest.onCheck();
    } finally { if (request.current === controller) request.current = null; }
  }, [aim, arrivedAt, memory, say, still]);

  function ask(question: string) {
    // A player who speaks first is not made to wait for the greeting.
    if (request.current) { if (!greeting) return; withdraw(); }
    memory.addTurn({ role: "player", kind: "question", text: question, ...(trialNamed(question) ? { trial: trialNamed(question)! } : {}) });
    void consultOracle({ kind: asksForProphecy(question) ? "prophecy" : "question", question });
  }
  function withdraw() { request.current?.abort(); request.current = null; pending.current = null; setStage(null); setLive(null); p.onSilence(); }
  function replay() {
    const last = [...data.turns].reverse().find(t => t.role === "oracle");
    if (!last) return;
    p.onSilence();
    for (const s of last.text.match(/[^.!?…]+[.!?…]+["'”’)]*|[^.!?…]+$/g) ?? [last.text]) if (s.trim()) p.onSpeak(s.trim(), { keep: true, onStart: () => setSubtitle(s.trim()), onEnd: () => setSubtitle("") });
  }

  // She speaks first, once the temple is open and a model can answer: a greeting written from the voyage as it stands.
  const lastGreeting = useMemo(() => [...memory.snapshot().turns].reverse().find(t => t.role === "oracle"), [memory]);
  useEffect(() => {
    if (!open || greeted.current || p.model.status !== "online") return;
    greeted.current = true;
    const newest = memory.snapshot().attempts.at(-1)?.at ?? 0;
    if (lastGreeting && Date.now() - lastGreeting.at < GREET_AGAIN_MS && newest < lastGreeting.at) return;
    void consultOracle({ kind: "greeting", question: "" });
  }, [open, p.model.status, consultOracle, lastGreeting, memory]);

  // Arriving: the temple lights, Pythia is named, then the conversation opens.
  const arrived = useCallback(() => setOpen(true), []);
  useLayoutEffect(() => {
    if (!open || still || !root.current) return;
    memory.setPrefs({ introSeen: true });
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ defaults: { ease: "power3.out" } });
      const named = entrance === "full" && !root.current?.hasAttribute("data-skipped");
      if (named) { setNaming(true); tl.fromTo(".dl-intro > *", { opacity: 0, y: 14, filter: "blur(6px)" }, { opacity: 1, y: 0, filter: "blur(0px)", duration: 1.1, stagger: 0.28 })
        .to(".dl-intro", { opacity: 0, duration: 0.8, ease: "sine.in" }, "+=1.1").call(() => setNaming(false)); }
      tl.fromTo(".do-bar", { opacity: 0, y: -12 }, { opacity: 1, y: 0, duration: 0.8, clearProps: "opacity,transform" }, named ? "-=0.5" : 0)
        .fromTo(".do-panel", { "--lg-fade": 0, x: 14 }, { "--lg-fade": 1, x: 0, duration: 0.45, clearProps: "transform" }, "<0.1");
    }, root);
    return () => ctx.revert();
  }, [open, still, entrance, memory]);
  useEffect(() => { if (open && still) memory.setPrefs({ introSeen: true }); }, [open, still, memory]);
  useEffect(() => { if (open) props.current.headingRef.current?.focus({ preventScroll: true }); }, [open]);

  const shown = useMemo(() => data.turns.filter(t => t.id !== holding).slice(-40), [data.turns, holding]);
  const asks = useMemo(() => suggestions(a), [a]);
  // The player's record, trial by trial, kept in the journal: the same facts Pythia may cite.
  const record = useMemo(() => a.attempted.map(id => ({ trial: id, name: a.profiles[id].name, facts: evidenceFor(a.profiles[id]).map(e => e.text) })).filter(r => r.facts.length), [a]);
  const blocked = journal || !!card;
  // Opening an overlay makes the interface inert, which drops its focus: where it was is noted first and given back after.
  const returnTo = useRef<HTMLElement | null>(null);
  useEffect(() => { if (blocked || !returnTo.current) return; returnTo.current.focus({ preventScroll: true }); returnTo.current = null; }, [blocked]);

  return <main ref={root} className="dl-screen" data-open={open || undefined} data-skipped={skipped || undefined} data-naming={naming || undefined} data-expanded={expanded || undefined} data-stage={stage ?? undefined} aria-labelledby="dl-title">
    <OracleTemple still={still} quality={p.quality} stage={stage} speaking={p.speaking} done={a.cleared.length ? Object.keys(a.profiles).map(id => a.cleared.includes(id as never)) : Array(8).fill(false)} origin={origin} entrance={entrance} onRevealed={arrived} />
    {entrance === "full" && !still && <div className="dl-intro" aria-hidden="true"><b>Pythia</b><span>The voice of fate</span></div>}
    {!open && !still && <button type="button" className="dl-skip" onClick={() => { setSkipped(true); setOpen(true); }}>Skip</button>}

    <div className="dl-interface" inert={blocked || !open}>
      <header className="gl-bar do-bar" data-lg="crystal" data-tint="smoked">
        <GlassLayers preset="crystal" />
        <button type="button" className="do-wordmark" onClick={p.onMenu} aria-label="Main menu"><LaurelBranch size={24} /><span>Farshore</span></button>
        <p className="do-place"><i aria-hidden="true" /><span>Oracle of Delphi</span><i aria-hidden="true" /></p>
        <div className="do-bar-right">{p.corner}<GlassButton className="do-return" aria-label="Return to voyage" onClick={p.onLeave}><ArrowLeft size={17} strokeWidth={1.6} aria-hidden="true" /><span>Return to voyage</span></GlassButton></div>
      </header>

      <OracleConversation turns={shown} live={live} stage={stage} greeting={greeting} error={error} state={state} suggestions={stage || live ? [] : asks} still={still} expanded={expanded} speaking={p.speaking} inputRef={input}
        heading={<h1 id="dl-title" ref={p.headingRef as RefObject<HTMLHeadingElement>} tabIndex={-1}>Pythia{testMode && <small className="dl-test-badge">Test mode</small>}</h1>}
        voice={<OracleVoiceControls speak={speakAloud} speaking={p.speaking} subtitles={p.subtitles} canReplay={data.turns.some(t => t.role === "oracle")}
          onSpeak={on => { memory.setPrefs({ speak: on }); if (on && !p.voiceOn) p.onVoice(true); if (!on) p.onSilence(); }} onReplay={replay} onStop={p.onSilence} onSubtitles={p.onSubtitles} />}
        onExpand={setExpanded} onAsk={ask} onProphecy={() => ask("Give me a prophecy.")} onJournal={() => { returnTo.current = document.activeElement as HTMLElement; setJournal(true); }} onCancel={withdraw}
        onRetry={() => { const again = pending.current; if (again) void consultOracle(again); else setError(null); }} onCheck={p.onCheck} onSettings={p.onSettings}
        onListening={on => { if (on) p.onSilence(); }} />

      {/* The ritual, in the temple itself: what is really being done, as it is done. */}
      <AnimatePresence>{stage && <motion.div key="ritual" className="dl-ritual dl-ritual-scene" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.6 }} aria-hidden="true">
        <RitualDial stage={STAGE_INDEX[stage]} /><div><AnimatePresence mode="wait"><motion.span key={stage} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.35 }}>{STAGE_WORDS[stage]}</motion.span></AnimatePresence><SprigRule /></div>
      </motion.div>}</AnimatePresence>
    </div>

    {p.subtitles && <div className="dl-subtitle" aria-hidden="true"><AnimatePresence mode="wait">{subtitle && <motion.p key={subtitle} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.4 }}>{subtitle}</motion.p>}</AnimatePresence></div>}

    <AnimatePresence>{journal && <motion.div key="journal" className="dl-layer" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.4 }}>
      <ProphecyJournal prophecies={data.prophecies} attempts={data.attempts} verdicts={data.verdicts} record={record} sync={memory.sync} onClose={() => setJournal(false)} onForget={what => memory.forget(what)} />
    </motion.div>}</AnimatePresence>
    {card && <ProphecyReveal prophecy={card.prophecy} saved={card.saved} still={still} onSave={() => { memory.saveProphecy(card.prophecy); p.onSound([{ sound: "relic", gain: 0.6 }]); setCard({ ...card, saved: true }); }} onClose={() => { setCard(null); p.onSilence(); }}
      onSound={moment => { if (moment === "rise") p.onSound([{ sound: "vapour", gain: 0.7 }, { sound: "temple-bowl", gain: 0.5, rate: 0.84, delay: 0.5 }]); else { p.onSound([{ sound: "temple-bowl", gain: 0.6, rate: 1.26 }]); p.onMusic?.("prophecy"); } }} />}
  </main>;
}
