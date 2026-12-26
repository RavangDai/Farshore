// Authoritative arcade rules. The game picks the rival's bounded plan
// (`gamePlan`) from the player's recent attempts; difficulty, warnings, hit
// detection, success conditions and campaign progress are all fixed rules.
import { HERO, ITEMS, WORLD } from "../lore/names.ts";
export const ARCADE_SAVE = "farshore-arcade-v1";
export const ARCADE_PREFS = "farshore-arcade-preferences-v1";
export type LegacyTrialId = "cyclops" | "circe" | "sirens" | "scylla" | "bow";
export type TrialId = LegacyTrialId | "lotus" | "aeolus" | "calypso";
export type Difficulty = "easy" | "normal" | "hard";
export type OpponentSource = "standard" | "ai";
export type Focus = "left" | "center" | "right" | "balanced" | "early" | "late";
export type PlanId = "alternating" | "focused" | "sweep" | "steady" | "swell" | "echo" | "patient" | "surge" | "feint" | "rounds" | "guard" | "stalk" | "patrol" | "pincer" | "undertow";
export type OpponentPlan = { planId: PlanId; focus: Focus; source: OpponentSource };
// The eight trials, in voyage order. Ids are internal and stable (saves, tests
// and asset names use them); every name a player sees comes from here or from
// the lore registry (src/lib/lore/names.ts).
const PATROL = ["patrol", "pincer", "undertow"] as PlanId[];
const TIMING = ["balanced", "early", "late"] as Focus[];
export const trials = [
  {
    id: "lotus" as TrialId, title: "The Hushbloom Garden", location: "Isle of Somnar", character: "The Thornwardens", portrait: 6, tile: 1, kind: "Maze rescue",
    objective: "Find three sleeping sailors and bring each back to the ship before the dreambloom takes hold.",
    controls: "Arrows / WASD to move, or use the compass. Touch a sailor to lead them home. Gold wakeroot keeps the wardens back for a while.",
    story: `On the Isle of Somnar the dreambloom has put your crew to sleep among the terraces. Wake them one by one and lead them back to ${HERO.ship}.`,
    quote: "Intruder. The garden keeps what sleeps in it.",
    success: "The last sailor stirs aboard. The first Veilstone glows in the prow.",
    lore: "Murals on the garden walls show the islanders asleep, every one of them facing the sea. Someone wanted them not to hear something.",
    standard: "Guardians patrol the garden. Rescue one sailor at a time and return to the ship.",
    adaptive: "Wardens sense you along the paths, not through hedges. On Medium they hunt you and cut ahead on your route; on Hard three wardens hunt, intercept and guard the way home.",
    plans: PATROL, focuses: TIMING,
  },
  {
    id: "cyclops" as TrialId, title: "The Deepshepherd's Hollow", location: "Isle of Grael", character: "Gorrath the Deepshepherd", portrait: 5, tile: 0, kind: "Three-lane runner",
    objective: "Escape the Hollow. Dodge boulders, jump broken floors, and slide beneath beams.",
    controls: "A / D or Left / Right switch lanes. W / Up / Space jumps. S / Down slides. Mossgoats restore one life. Watch the chase gap.",
    story: "You lifted the Veilstone from Gorrath's chain, and the eyeless giant woke. Run through the collapsing Hollow before it catches you.",
    quote: "I hear your heart, little thief. Every step of it.",
    success: "Daylight takes you. Behind you, the Hollow falls quiet.",
    lore: "Gorrath hunts by tremor, not by sight. The chain on its ankle is Veilkeeper work: it was set here to guard, not born a monster.",
    standard: "The Deepshepherd attacks in a predictable rotation. Every obstacle has at least two seconds of warning.",
    adaptive: "Gorrath fixes on your footsteps while it winds up and locks on before it throws, early enough to dodge. On Hard it leads you into the lane you must dodge into.",
    plans: ["alternating", "focused", "sweep"] as PlanId[], focuses: ["left", "center", "right"] as Focus[],
  },
  {
    id: "aeolus" as TrialId, title: "The Gale Reaches", location: "The Gale Reaches", character: "Saevra the Sky-Ray", portrait: 9, tile: 3, kind: "Wind sailing",
    objective: "Sail the Reaches to the harbour, threading every gate between the Veilkeeper beacons.",
    controls: "Up / Down or W / S steer across the channel. Hold Space for full sail: faster, but every wind pushes harder. Golden gusts score and speed you on (every fourth mends the hull); purple crosswinds shove you toward the rocks.",
    story: `Saevra circles the Reaches on wings wider than ${HERO.ship}'s sails. Her wingbeat is the crosswind; the beacons mark the only safe channel through.`,
    quote: "Hold your course, captain, if you can.",
    success: "The beacons fall behind. The harbour opens ahead.",
    lore: "Seen from the crow's nest, the lines of beacons trace a pattern across the water: a ward, drawn by the Veilkeepers.",
    standard: "The gates follow a gentle wave and Saevra sends her crosswinds toward the nearer shore, each one shown on the water before it blows.",
    adaptive: "Saevra reads your helm: on Hard her crosswinds shove you off the next gate from where your course is taking you, and the steady wind leans against your turns. Every gate is in view well before you reach it.",
    plans: PATROL, focuses: TIMING,
  },
  {
    id: "circe" as TrialId, title: "The Glass Conservatory", location: "Isle of Vitrine", character: "Vessaline", portrait: 7, tile: 2, kind: "Stealth horror",
    objective: `Steal ${ITEMS.ward}, free three crewmates from the glass, and get out the door.`,
    controls: "W A S D or the arrows to creep, hold Shift to run, Space to take, free or hide. Drag to look around. She hears running and sees by her lamp; low beds hide you while you creep, and ferns hide you completely.",
    story: `Vessaline has turned three of your crew to glass and stood them among her plants. Steal the ${ITEMS.ward} that breaks the spell, free them, and get out before she adds you to the collection.`,
    quote: "Such a fine figure. I know just where I would stand you.",
    success: "The glass cracks and falls away. Your crew stands beside you again.",
    lore: "Vessaline was a Veilkeeper scholar once. She says it plainly: the world was not broken. It was locked.",
    standard: "Vessaline walks the same rounds with her lamp, and comes to look at anything she hears.",
    adaptive: "Vessaline keeps coming back to whatever you have not stolen yet, or is drawn to the part of the glasshouse you are in.",
    plans: ["rounds", "guard", "stalk"] as PlanId[], focuses: TIMING,
  },
  {
    id: "sirens" as TrialId, title: "The Choir Narrows", location: "The Choir Narrows", character: "The Hollow Choir", portrait: 11, tile: 4, kind: "Rhythm",
    objective: "Strike every note on the golden line and finish the song before the Lure reaches 100%.",
    controls: "Press A / S / D / F, or tap a lane, as each note reaches the golden line. [ and ] adjust the timing if your strikes feel early or late.",
    story: "Masked singers stand on the coral spires and sing in a voice that is not theirs. Answer them on the Wayharp and keep the oars moving past the rocks.",
    quote: `Stay, ${HERO.name}. We know where ${WORLD.homeland} went.`,
    success: "The song breaks apart in the mist. The crew rows on.",
    lore: `The Choir's song names ${HERO.first}, and it names ${WORLD.homeland}. Whatever sings through them has been listening for a long time.`,
    standard: "The Choir sings learnable four-lane patterns at a steady tempo.",
    adaptive: "Between verses the Choir weighs the patterns it could sing next against the lanes you miss, and leans the next verse on them. The tempo never changes mid-song.",
    plans: ["steady", "swell", "echo"] as PlanId[], focuses: TIMING,
  },
  {
    id: "scylla" as TrialId, title: "The Gullet Strait", location: "The Gullet Strait", character: "Vhorrak and the Gullet", portrait: 12, tile: 4, kind: "Naval boss",
    objective: "Reach 100% escape before the hull breaks or the Gullet takes the ship.",
    controls: "Up / Down or W / S move the shield between the high, middle and low lanes. Hold Space to row away from the whirlpool; release it to raise the shield before a strike lands.",
    story: "Six barbed tendrils strike from the cliff while the Gullet drags the hull into its spin. Guard the starboard side and keep the oars pulling.",
    quote: "Watch the tendrils. Feel the current. You cannot watch only one.",
    success: "Your battered ship reaches open water beyond the strait.",
    lore: `Past the strait, for one moment, a lighthouse beam shows beyond the Veil. ${WORLD.homeland}'s light.`,
    standard: "Vhorrak sends a repeating sequence of six tendrils. The Gullet pulses at a steady rhythm.",
    adaptive: "Vhorrak aims successive tendrils around your shield; the Gullet times its pull to the incoming strikes.",
    plans: PATROL, focuses: TIMING,
  },
  {
    id: "calypso" as TrialId, title: "The Driftwreck Crossing", location: "The Still Isle", character: "The Veilstorm", portrait: 13, tile: 3, kind: "Raft hopping",
    objective: "Cross the drifting timbers and reach the distant shore before the storm closes in.",
    controls: "Left / Right or A / D hop sideways. Up / W / Space hops forward. Down / S hops back. Stay on drifting timber and avoid the sea.",
    story: "Wrecked on the Still Isle, you could stay with its gentle keeper forever. Instead you cross the graveyard of drifting hulls while the Veilstorm throws its lightning.",
    quote: "The way on is earned, one crossing at a time.",
    success: "The crossing is behind you. The Veil is a little closer.",
    lore: `One hull in the graveyard carries a name ${HERO.first} knows: his father's. He went looking for the stones too.`,
    standard: "Timbers drift slowly. Look for the next safe landing before you jump.",
    adaptive: "Currents grow stronger on each difficulty. Predict the timber's drift and choose the broadest crossing.",
    plans: PATROL, focuses: TIMING,
  },
  {
    id: "bow" as TrialId, title: "The Hall of Twelve Rings", location: "Saltspire", character: "Corvane Hask", portrait: 17, tile: 5, kind: "Twelve-ring archery",
    objective: "Shoot through the line of twelve bronze rings. Every ring your arrow passes scores a point. After five arrows each, beat Corvane's total; ties go to him.",
    controls: "Aim with the mouse, the arrow keys or WASD, or drag on a touch screen. Hold the mouse button, Space or DRAW to pull the bow, then let go to shoot. A full draw flies flattest, but hold it too long and your arm trembles. Aim into the draught.",
    story: "The Veilkeepers' rite stands in a half-drowned hall: twelve bronze rings in a line, and the Veil's wind blowing through the sea doors. Corvane Hask wants the last stone as badly as you do.",
    quote: "Every captain in Saltspire has tried that rite. What makes you different?",
    success: "The arrow flies true through every ring. The eighth stone is yours, and the Veil begins to part.",
    lore: "Corvane wants the stones for what they can open. He has never asked what they were holding shut.",
    standard: "Corvane aims down the line and allows for only half the draught, so strong winds carry his arrows wide.",
    adaptive: "Corvane reads the draught fully, and when he leads he may lodge an arrow in one ring to narrow its opening for your next shot.",
    plans: ["patient", "surge", "feint"] as PlanId[], focuses: TIMING,
  },
];
export const planNames: Record<PlanId, string> = { alternating: "Blind search", focused: "Noise heatmap", sweep: "Exit ambush", steady: "Repeating melody", swell: "Weak-lane refrain", echo: "Trick-note echo", patient: "Patient marksman", surge: "Wind reader", feint: "Block-shot gambit", rounds: "Nightly rounds", guard: "Keeper of the beds", stalk: "Drawn to you", patrol: "Six-head patrol", pincer: "Shield pincer", undertow: "Synchronized undertow" };
export function planLabel(id: TrialId, plan: OpponentPlan) {
  const names: Partial<Record<TrialId, Partial<Record<PlanId, string>>>> = {
    lotus: { patrol: "Garden patrol", pincer: "Pincer pursuit", undertow: "Junction interception" },
    cyclops: { alternating: "Cave patrol", focused: "Lane pursuit", sweep: "Lane prediction" },
    aeolus: { patrol: "Gentle breeze", pincer: "Shifting winds", undertow: "Counter-gusts" },
    calypso: { patrol: "Drifting currents", pincer: "Storm watch", undertow: "Landing prediction" },
  };
  return names[id]?.[plan.planId] || planNames[plan.planId];
}
export const difficultyNames: Record<Difficulty, string> = { easy: "Easy", normal: "Medium", hard: "Hard" };
export const trialFor = (id: TrialId) => trials.find(t => t.id === id)!;
export function validPlan(id: TrialId, value: unknown): value is OpponentPlan {
  if (!value || typeof value !== "object") return false;
  const p = value as OpponentPlan, t = trialFor(id);
  return t.plans.includes(p.planId) && t.focuses.includes(p.focus) && ["standard", "ai"].includes(p.source) && Object.keys(p).length === 3;
}
export function standardPlan(id: TrialId): OpponentPlan {
  return { planId: trialFor(id).plans[0], focus: id === "cyclops" ? "center" : "balanced", source: "standard" };
}
export function planDescription(id: TrialId, plan: OpponentPlan) {
  return `${planLabel(id, plan)}. ${plan.source === "standard" ? trialFor(id).standard : trialFor(id).adaptive}`;
}
export function adaptivePlan(id: TrialId): OpponentPlan { return { ...standardPlan(id), planId: trialFor(id).plans[1], source: "ai" }; }

/**
 * The rival's tactic for the next round, chosen by the game from the player's
 * last attempts (up to five, oldest first): the gentler of the two adaptive
 * tactics after two losses in a row, the sharper one otherwise. The cave's
 * focus is the lane you spent longest in, and the Choir leans on the lane you
 * missed most, over all of them. No model is involved; the same history always
 * gives the same tactic, and `reason` says why in plain words.
 */
export function gamePlan(id: TrialId, recent: AttemptSummary[]): { plan: OpponentPlan; reason: string } {
  const t = trialFor(id), [, gentle, sharp] = t.plans;
  const lanes = [0, 1, 2].map(i => recent.reduce((sum, a) => sum + a.laneMs[i], 0)), most = Math.max(...lanes);
  const early = recent.reduce((n, a) => n + a.early, 0), late = recent.reduce((n, a) => n + a.late, 0);
  const missed = [0, 1, 2, 3].map(i => recent.reduce((n, a) => n + (a.laneMisses?.[i] ?? 0), 0)), worst = Math.max(...missed);
  const focus: Focus = id === "cyclops" ? (most > 0 ? (["left", "center", "right"] as const)[lanes.indexOf(most)] : "center") : early > late ? "early" : late > early ? "late" : "balanced";
  const lastTwo = recent.slice(-2), losses = lastTwo.length === 2 && lastTwo.every(a => !a.won);
  if (id === "sirens") {
    const lane = ["red", "blue", "green", "gold"][missed.indexOf(worst)];
    return worst > 0
      ? { plan: { planId: gentle, focus, source: "ai" }, reason: `You missed most notes in the ${lane} lane, so the Choir leans its melodies on it.` }
      : { plan: { planId: sharp, focus, source: "ai" }, reason: recent.length ? "You missed no lane more than another, so the Choir sings its trick-note echo." : "A first meeting: the Choir opens with its trick-note echo." };
  }
  if (losses) return { plan: { planId: gentle, focus, source: "ai" }, reason: `Two losses in a row, so ${t.character} plays the gentler tactic.` };
  return { plan: { planId: sharp, focus, source: "ai" }, reason: !recent.length ? `A first meeting: ${t.character} opens with the sharper tactic.` : `You ${recent.at(-1)?.won ? "won your last attempt" : "have not lost twice in a row"}, so ${t.character} plays the sharper tactic.` };
}
export type AttemptSummary = { won: boolean; source: OpponentSource; hits: number; successes: number; early: number; late: number; misses: number; laneMs: [number, number, number]; laneMisses?: [number, number, number, number]; score?: number; timeMs?: number; difficulty?: Difficulty };
export type Medal = "gold" | "silver" | "bronze";
export type BestRun = { score: number; timeMs: number; medal: Medal };
export type TrialRecord = { cleared: "pending" | "cleared" | "assisted"; attempts: number; recent: AttemptSummary[]; bests: Partial<Record<Difficulty, BestRun>> };
export type ArcadeSave = { version: 3; started: boolean; legacy: boolean; records: Record<TrialId, TrialRecord> };
/**
 * The first trial still to clear, in story order, or null when all are done. Trials open in any order,
 * so the voyage from the island just played may pass one already cleared (Hushbloom to the Gale Reaches
 * when the Deepshepherd's Hollow was won first): the film numbers both by their place in the story.
 */
export function nextPendingTrial(records: Record<TrialId, Pick<TrialRecord, "cleared">>): TrialId | null {
  return trials.find(t => records[t.id].cleared === "pending")?.id ?? null;
}

export function newArcade(): ArcadeSave {
  const records = {} as Record<TrialId, TrialRecord>;
  for (const trial of trials) records[trial.id] = { cleared: "pending", attempts: 0, recent: [], bests: {} };
  return { version: 3, started: false, legacy: false, records };
}
export function validSummary(value: unknown): value is AttemptSummary {
  if (!value || typeof value !== "object") return false;
  const a = value as AttemptSummary;
  if (a.score !== undefined && (!Number.isInteger(a.score) || a.score < 0 || a.score > 1000000) || a.timeMs !== undefined && (!Number.isInteger(a.timeMs) || a.timeMs < 0 || a.timeMs > 3600000) || a.difficulty !== undefined && !["easy", "normal", "hard"].includes(a.difficulty)) return false;
  return typeof a.won === "boolean" && ["standard", "ai"].includes(a.source) && [a.hits, a.successes, a.early, a.late, a.misses].every(n => Number.isInteger(n) && n >= 0 && n <= 100) && Array.isArray(a.laneMs) && a.laneMs.length === 3 && a.laneMs.every(n => Number.isInteger(n) && n >= 0 && n <= 60000) && (a.laneMisses === undefined || Array.isArray(a.laneMisses) && a.laneMisses.length === 4 && a.laneMisses.every(n => Number.isInteger(n) && n >= 0 && n <= 100));
}
export function readArcade(raw: string | null): ArcadeSave | null {
  try {
    if (!raw || raw.length > 10000) return null;
    const v = JSON.parse(raw);
    if (![1, 2, 3].includes(v?.version) || typeof v.started !== "boolean" || !v.records || Object.keys(v.records).length !== (v.version === 1 ? 3 : v.version === 2 ? 5 : 8) || (v.version >= 2 && typeof v.legacy !== "boolean")) return null;
    const result = newArcade(); result.started = v.started; result.legacy = v.version < 3 || v.legacy;
    // Older saves kept fewer trials: version 1 three, version 2 five.
    const route: TrialId[] = v.version === 1 ? ["cyclops", "sirens", "bow"] : v.version === 2 ? ["cyclops", "circe", "sirens", "scylla", "bow"] : trials.map(t => t.id);
    for (const id of route) {
      const r = v.records[id];
      if (!r || !["pending", "cleared", "assisted"].includes(r.cleared) || !Number.isInteger(r.attempts) || r.attempts < 0 || r.attempts > 99999 || !Array.isArray(r.recent) || r.recent.length > 2 || r.recent.length > r.attempts || !r.recent.every(validSummary)) return null;
      if (!v.started && (r.attempts > 0 || r.cleared !== "pending")) return null;
      const bests: TrialRecord["bests"] = {};
      if (r.bests !== undefined) {
        if (!r.bests || typeof r.bests !== "object" || Object.keys(r.bests).some(k => !["easy", "normal", "hard"].includes(k))) return null;
        for (const difficulty of ["easy", "normal", "hard"] as Difficulty[]) {
          const best = r.bests[difficulty];
          if (best === undefined) continue;
          if (!best || r.cleared !== "cleared" || !Number.isInteger(best.score) || best.score < 0 || best.score > 1000000 || !Number.isInteger(best.timeMs) || best.timeMs < 0 || best.timeMs > 3600000 || !["gold", "silver", "bronze"].includes(best.medal)) return null;
          bests[difficulty] = { score: best.score, timeMs: best.timeMs, medal: best.medal };
        }
      }
      result.records[id] = { cleared: r.cleared, attempts: r.attempts, recent: r.recent.map((a: AttemptSummary) => ({ ...a, laneMs: [...a.laneMs] })), bests };
    }
    return result;
  } catch { return null; }
}
// Every trial is open as soon as a voyage has started — play them in any
// order, any number of times. `id` is still checked against the real trial
// list so an unknown id never slips through as "open".
export function unlocked(save: ArcadeSave, id: TrialId) {
  return save.started && trials.some(t => t.id === id);
}
export function medalFor(summary: Pick<AttemptSummary, "hits" | "misses">): Medal { return summary.hits === 0 && summary.misses === 0 ? "gold" : summary.hits + summary.misses <= 2 ? "silver" : "bronze"; }
export function finishAttempt(save: ArcadeSave, id: TrialId, summary: AttemptSummary): ArcadeSave {
  if (!unlocked(save, id) || !validSummary(summary)) return save;
  const old = save.records[id];
  const bests = { ...old.bests };
  if (summary.won && summary.difficulty && summary.score !== undefined && summary.timeMs !== undefined) {
    const best = bests[summary.difficulty], medal = medalFor(summary), rank = { bronze: 0, silver: 1, gold: 2 };
    bests[summary.difficulty] = { score: Math.max(best?.score ?? 0, summary.score), timeMs: Math.min(best?.timeMs ?? Infinity, summary.timeMs), medal: best && rank[best.medal] > rank[medal] ? best.medal : medal };
  }
  return { ...save, records: { ...save.records, [id]: { cleared: summary.won ? "cleared" : old.cleared, attempts: Math.min(99999, old.attempts + 1), recent: [...old.recent, summary].slice(-2), bests } } };
}
export function assistTrial(save: ArcadeSave, id: TrialId): ArcadeSave {
  if (!unlocked(save, id) || save.records[id].cleared !== "pending") return save;
  return { ...save, records: { ...save.records, [id]: { ...save.records[id], cleared: "assisted" } } };
}
export const clearedCount = (save: ArcadeSave) => trials.filter(t => save.records[t.id].cleared !== "pending").length;
export function challengeObjective(id: TrialId, difficulty: Difficulty) {
  const tier = ["easy", "normal", "hard"].indexOf(difficulty);
  return id === "scylla" ? `Row through the strait to 100% escape, blocking Vhorrak's strikes on the way. ${["Long warnings.", "Faster strikes from the second phase.", "Fast combinations in the last phase."][tier]}` : trialFor(id).objective;
}
