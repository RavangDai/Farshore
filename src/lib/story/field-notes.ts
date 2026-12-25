import { isAdventure, isCave, type GameState } from "../arcade/arcade-runtime.ts";
import { AVOIDANCE, caveProgress } from "../encounters/cave-runner.ts";
import { BOW, arrowTime, draughtAllowance, strikeZ } from "../encounters/mythic.ts";
import { errandOf } from "../encounters/glasshouse.ts";
import type { TrialId } from "../arcade/arcade.ts";
import { FIGURES, RIVAL } from "../lore/names.ts";

export const fieldNotes: Record<TrialId, { region: string; bonus: string; lesson: string; keys: string[] }> = {
  lotus: { region: "THE ISLE OF SOMNAR", bonus: "Find three Warden seals · +125 each", lesson: "Lead one sailor at a time. Wakeroot protects you for 14 seconds. Easy mode marks the way back to the ship.", keys: ["WASD", "ARROWS"] },
  cyclops: { region: "BENEATH THE ISLE OF GRAEL", bonus: "Timed jumps and slides · +200 each", lesson: "Read the prompt above each hazard: JUMP, SLIDE, or DODGE. A red lane means a boulder is already locked there — leave it. Sheep restore a life.", keys: ["A / D", "W / SPACE", "S"] },
  aeolus: { region: "THE GALE REACHES", bonus: "Ride the golden gust through a gate without touching rock", lesson: "Steer for the golden gust before each gate and sail between the buoys. Hold Space for full sail in open water; let go under a purple crosswind. Every fourth gate's gust mends the hull.", keys: ["↑ / ↓ STEER", "SPACE SAIL"] },
  circe: { region: "THE ISLE OF VITRINE", bonus: "Get out without being caught · +500", lesson: "Creep past the low beds and she neither sees nor hears you. Run only when her lamp turns red, then hide in a fern. Hard rain covers your noise; lightning gives you away.", keys: ["WASD", "SHIFT RUN", "SPACE"] },
  sirens: { region: "THE CHOIR NARROWS", bonus: "Finish the song without a missed note", lesson: "Strike each string as its note reaches the golden line. Unbroken hits raise your multiplier; a miss raises temptation.", keys: ["A", "S", "D", "F"] },
  scylla: { region: "THE GULLET STRAIT", bonus: "Perfect parry · +250 and a surge of escape", lesson: "A glowing mouth and a purple lane mark each strike. Move the shield to that lane and release Space before it lands; raise it at the last moment for a perfect parry. Row between strikes, or the Gullet drags you back.", keys: ["↑ / ↓", "SPACE"] },
  calypso: { region: "THE STORM BEYOND THE STILL ISLE", bonus: "Three driftwood pieces repair one life at shore", lesson: "Hop toward the bright driftwood bundles. Each current offers one bundle per crossing. Red marks warn of a locked lightning strike.", keys: ["WASD", "SPACE"] },
  bow: { region: "THE HALL OF TWELVE RINGS", bonus: "Send one arrow through all twelve rings", lesson: "Aim into the draught: the gauge shows which way it blows. Draw fully for the flattest flight, and let go before your arm trembles. Corvane wins ties.", keys: ["AIM: MOUSE / ARROWS", "DRAW: HOLD CLICK / SPACE"] },
};

export function encounterCue(s: GameState): { title: string; detail: string; value: string; fill: number; danger?: boolean } {
  if (isCave(s)) {
    // The nearest hazard the player still has time to answer.
    const next = s.obstacles
      .filter(o => !o.resolved && o.z > 0 && o.z < 56)
      .sort((a, b) => a.z - b.z)[0];
    const locked = s.cyclops.state === "winding" ? s.cyclops.windLane : s.boulders.find(b => !b.resolved)?.lane ?? -1;
    const laneName = ["LEFT", "CENTRE", "RIGHT"];
    const seconds = next ? Math.max(0, next.z / Math.max(1, s.speed)) : 0;
    // While he winds up his aim follows you; it is only committed once it locks.
    const aiming = s.cyclops.state === "winding" && !s.cyclops.locked;
    if (locked === s.lane) {
      return {
        title: aiming ? `HE IS AIMING AT YOU · ${laneName[locked]}` : `BOULDER LOCKED · ${laneName[locked]}`,
        detail: aiming ? "His aim follows you. When the ring turns red he has locked on: then step aside." : "Gorrath has committed to this lane. Step aside before it lands.",
        value: `${s.sheepSaved} mossgoats · ${s.precision} precise`,
        fill: caveProgress(s),
        danger: true,
      };
    }
    if (next && next.lane === s.lane) {
      const rule = AVOIDANCE[next.kind];
      return {
        title: `${rule.prompt} · ${next.kind.toUpperCase()}`,
        detail: `${rule.jump ? "Jump it" : rule.slide ? "Slide under it" : "Change lanes"} — ${seconds.toFixed(1)}s away.`,
        value: `${s.sheepSaved} mossgoats · ${s.precision} precise`,
        fill: caveProgress(s),
        danger: seconds < 0.8,
      };
    }
    return {
      title: s.zone === "daylight" ? "DAYLIGHT · RUN FOR THE MOUTH" : s.zone === "collapse" ? "THE HALL IS COMING DOWN" : "RUN FOR THE DAYLIGHT",
      detail: locked >= 0
        ? `A boulder is locked on the ${laneName[locked].toLowerCase()} lane. Stay clear of it.`
        : "Watch the prompt above each hazard. Glowing mossgoats restore a life.",
      value: `${s.sheepSaved} mossgoats · ${s.precision} precise`,
      fill: caveProgress(s),
      danger: s.cyclops.gap < 24,
    };
  }
  if (isAdventure(s)) {
    if (s.id === "lotus") return { title: s.carrying ? "BRING YOUR SAILOR HOME" : s.protection ? "WAKEROOT'S PROTECTION" : "FIND YOUR LOST CREW", detail: s.carrying ? "The ship waits in the lower-left garden." : s.protection ? "Guardians cannot harm you while the golden ward holds." : "Touch a sailor, then lead them to the ship. Relics are optional.", value: s.protection ? `${Math.ceil(s.protection / 1000)}s ward` : `${s.relicsFound}/3 relics`, fill: s.protection ? s.protection / 14000 : s.relicsFound / 3 };
    if (s.id === "cyclops") {
      const o = s.obstacles.filter(o => !["coin", "sheep"].includes(o.kind)).sort((a, b) => a.remaining - b.remaining)[0];
      const lane = o ? ["LEFT", "CENTER", "RIGHT"][o.lane] : "";
      return { title: o ? `${o.kind === "beam" ? "SLIDE" : o.kind === "rock" ? "CHANGE LANES" : "JUMP OR DODGE"} · ${lane}` : "MAKE FOR DAYLIGHT", detail: o ? `${o.kind.toUpperCase()} arrives in ${(Math.max(0, o.remaining) / 1000).toFixed(1)}s. The targeted lane is locked.` : "Watch for a gold coin or a mossgoat on your next stretch.", value: `${s.coins} coins · ${s.precision} precise`, fill: o ? 1 - o.remaining / o.warning : 0, danger: !!o && o.remaining < 1200 && s.lane === o.lane };
    }
    if (s.id === "aeolus") {
    const g = s.gates.find(g => g.x > 110), crosswind = s.winds.some(w => w.warn <= 0 && w.x < 300 && w.x + w.len > 100);
    const title = crosswind ? "CROSSWIND · REEF AND STEER AGAINST IT" : g ? s.y > g.center + 20 ? "STEER LEFT FOR THE GATE" : s.y < g.center - 20 ? "STEER RIGHT FOR THE GATE" : "HOLD THE GOLDEN LINE" : "MAKE FOR THE HARBOUR";
    return { title, detail: "Ride the golden gust between the buoys for a perfect passage. Ease the sail under purple crosswinds.", value: `${s.perfectPasses} perfect gates`, fill: Math.min(1, s.perfectPasses / 3), danger: crosswind || s.y < 50 || s.y > 350 };
  }
    return { title: s.lightning ? "LIGHTNING · LEAVE THE RED TIMBER" : s.row === 0 ? "CHOOSE YOUR NEXT LANDING" : "RIDE THE CURRENT", detail: s.lightning ? "The strike is locked. Hop to an unmarked timber." : "Bright driftwood bundles reward a careful detour. Three pieces repair a life at shore.", value: `${s.wood} driftwood / 3`, fill: Math.min(1, s.wood / 3), danger: !!s.lightning };
  }
  if (s.id === "circe") {
    const errand = errandOf(s).kind, hunted = s.her.mode === "hunt", left = s.crew.length - s.freed;
    return {
      title: s.phase === "caught" ? "SHE HAS YOU" : hunted ? "RUN AND HIDE" : s.hidden >= 0 ? "STAY STILL" : s.storm.phase === "warning" ? "LIGHTNING IS COMING" : errand === "door" ? "GET TO THE DOOR" : errand === "crew" ? "FREE A CREWMATE" : "STEAL THE WAKEROOT",
      detail: hunted ? "Break her line of sight, then climb into a fern." : s.feedback,
      value: `${s.freed} of ${s.crew.length} free`,
      fill: s.freed / s.crew.length,
      danger: hunted || s.phase === "caught" || (left > 0 && s.storm.phase === "warning"),
    };
  }
  if (s.id === "sirens") return { title: s.phase === "tutorial" ? "PRACTICE · FOUR NOTES" : `SECTION ${s.section} OF ${s.sections}`, detail: "Press the matching key when a note reaches the golden line.", value: `Combo ${s.combo}`, fill: Math.min(1, s.temptation / 100), danger: s.temptation >= 70 };
  if (s.id === "scylla") {
    const warned = s.attacks.filter(a => !a.result && s.clock >= a.warnAt).sort((a, b) => a.hitAt - b.hitAt)[0];
    const lanes = ["HIGH", "MIDDLE", "LOW"];
    return { title: warned ? `${lanes[warned.lane]} STRIKE COMING` : s.rowing ? "OARS IN THE WATER" : "ROW BETWEEN STRIKES", detail: warned ? "Move the shield to the glowing lane and stop rowing before it lands." : "Row between strikes; the undertow drags you back while the oars rest.", value: `Escape ${Math.round(s.escape)}%`, fill: s.escape / 100, danger: s.escape < 12 || s.hits >= 4 };
  }
  if (s.id === "bow") {
    const turns = s.practice ? 1 : BOW.turns, value = `You ${s.score} · Corvane ${s.rivalScore}`, fill = (s.shots.length + s.rivalShots.length) / (turns * 2);
    if (s.phase === "player") return {
      title: s.drawing ? (s.draw >= 1 ? "FULL DRAW · LET GO" : "DRAWING THE BOW") : s.blocked ? `RING ${s.blocked} IS NARROWED` : "THREAD ALL TWELVE RINGS",
      detail: s.drawing ? "Let go to loose. Hold a full draw too long and your arm trembles." : s.wind ? `The draught blows ${s.wind > 0 ? "right" : "left"}. Point at the holes, ${draughtAllowance(s.wind, s.difficulty).words} to the ${s.wind > 0 ? "left" : "right"}, then hold to draw.` : "Still air. Point at the holes, a touch high, then hold to draw.",
      value, fill,
    };
    // The result waits until the arrow has struck, so the toast never spoils the flight.
    const yours = s.phase === "rival" && s.timer < BOW.flightMs + BOW.resultMs, landed = !!s.shot && s.timer >= arrowTime(strikeZ(s.shot));
    if (yours) return { title: landed ? "YOUR ARROW STRIKES" : "YOUR ARROW FLIES", detail: landed ? s.feedback : "Watch it through the rings.", value, fill };
    return { title: `${RIVAL.first.toUpperCase()} SHOOTS`, detail: s.phase === "review" && landed ? s.rivalLine : "His arrow flies down the same line. Ties go to him.", value, fill };
  }
  return { title: s.phase === "warning" ? "EVADE THE MARKED SMASH" : "MOVE QUIETLY", detail: "Use the mossgoats for cover and keep one quiet step ready when Gorrath strikes.", value: `${s.turn} turns`, fill: s.turn / 32, danger: s.phase === "warning" };
}
