// What the campaign's HUD shows, as an external store (React reads snapshots
// through useSyncExternalStore; the game writes patches). The HUD decides
// nothing: health, the one objective, the crew count, the boss bar, the
// subtitle, a tutorial key, the title card and the fade all come from here.

import type { Action } from "../systems/input/profiles.ts";
import type { ChapterId, TutorialId } from "./chapters.ts";

export type Subtitle = { speaker: string | null; text: string; at: number };
export type TutorialPrompt = { id: TutorialId; actions: readonly Action[]; text: string; mouse?: "left" | "right" | "look" | null; at: number };
export type BossBar = { name: string; title: string; health: number; max: number; phase: number; vulnerable: boolean };
export type TitleCard = { numeral: string; title: string; line: string | null; at: number };
export type HelmGauge = { balance: number; held: number; need: number; warning: boolean };
export type ChapterEnd = { chapter: ChapterId; title: string; next: { numeral: string; title: string; line: string } | null; crew: number; seconds: number };
export type JourneyMapView = { from: string; to: string; progress: number };

export type CampaignSnapshot = {
  chapter: ChapterId;
  stage: string | null;
  health: number;
  maxHealth: number;
  objective: { id: string; label: string; hint: string | null; at: number } | null;
  crew: { rescued: number; total: number };
  boss: BossBar | null;
  /** An enemy that hit or was hit recently: its health above the bar (not the boss). */
  foe: { name: string; health: number; max: number } | null;
  /** A crewman the player must protect, while that fight lasts. */
  ward: { name: string; health: number; max: number } | null;
  subtitle: Subtitle | null;
  tutorial: TutorialPrompt | null;
  title: TitleCard | null;
  /** 0 clear - 1 black. */
  fade: number;
  /** A film is playing: the HUD hides, the letterbox shows. */
  cinematic: boolean;
  /** The film can be skipped (the hint shows). */
  skippable: boolean;
  /** One press made: the next skips (the hint says so). */
  skipArmed: boolean;
  helm: HelmGauge | null;
  /** Down: "You have fallen", then the checkpoint. */
  defeated: boolean;
  chapterEnd: ChapterEnd | null;
  journeyMap: JourneyMapView | null;
  /** A short notice (checkpoint reached, item taken). */
  notice: { text: string; at: number } | null;
  save: "idle" | "saving" | "saved" | "failed";
  /** A hit landed on the player (red edge pulse). */
  hurtAt: number;
  /** The weapon is drawn (after the crate). */
  armed: boolean;
};

export function initialCampaign(): CampaignSnapshot {
  return {
    chapter: "prologue",
    stage: null,
    health: 100,
    maxHealth: 100,
    objective: null,
    crew: { rescued: 0, total: 3 },
    boss: null,
    foe: null,
    ward: null,
    subtitle: null,
    tutorial: null,
    title: null,
    fade: 1,
    cinematic: false,
    skippable: false,
    skipArmed: false,
    helm: null,
    defeated: false,
    chapterEnd: null,
    journeyMap: null,
    notice: null,
    save: "idle",
    hurtAt: 0,
    armed: false,
  };
}

export class CampaignStore {
  private snapshot: CampaignSnapshot = initialCampaign();
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  get = () => this.snapshot;

  set(patch: Partial<CampaignSnapshot>) {
    let changed = false;
    for (const key of Object.keys(patch) as (keyof CampaignSnapshot)[]) {
      if (!Object.is(this.snapshot[key], patch[key])) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    this.snapshot = { ...this.snapshot, ...patch };
    for (const l of this.listeners) l();
  }

  notice(text: string) {
    this.set({ notice: { text, at: Date.now() } });
  }
}
