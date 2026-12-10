// The live profile for one visit to the open world.
//
// Loaded once by the page before the region boots (it decides which region
// that is), then shared by whichever runtime is running: travel disposes one
// runtime and starts the next with the same session, so the wallet, pack,
// ship and flags carry over without another read.
//
// Every change goes through `change()`, which mutates the working copy,
// publishes an immutable copy to listeners (the HUD and panels), and writes
// the profile soon (writes are coalesced and never overlap). A profile that
// existed but could not be read is played in memory and never written: the
// stored record (and its wallet) is left for a later build to read.

import { cloneProfile, freshProfile, Flags, FIRST_REGION, type WorldProfile } from "./profile.ts";
import { loadProfile, loadRawSave, storeProfile } from "./world-save.ts";

export type ProfileStatus = "fresh" | "loaded" | "repaired" | "unwritable";

export class ProfileSession {
  private working: WorldProfile;
  private published: WorldProfile;
  readonly flags: Flags;
  readonly status: ProfileStatus;
  readonly repaired: readonly string[];
  private listeners = new Set<(p: WorldProfile) => void>();
  private writing: Promise<void> | null = null;
  private again = false;
  private timer: number | null = null;
  lastError: string | null = null;

  private constructor(profile: WorldProfile, status: ProfileStatus, repaired: readonly string[]) {
    this.working = profile;
    this.flags = new Flags(profile.flags);
    this.published = cloneProfile(profile);
    this.status = status;
    this.repaired = repaired;
  }

  /**
   * Read the profile (or make the first one). A shore that was finished before
   * this profile existed opens Ithaca straight away.
   */
  static async open(regions: readonly string[], unlocks: Readonly<Record<string, string>>): Promise<ProfileSession> {
    const loaded = await loadProfile(regions);
    let session: ProfileSession;
    if (loaded.profile) session = new ProfileSession(loaded.profile, loaded.repaired.length ? "repaired" : "loaded", loaded.repaired);
    else if (loaded.existed) session = new ProfileSession(freshProfile(), "unwritable", []);
    else session = new ProfileSession(freshProfile(), "fresh", []);
    // Regions opened by finishing another one (the region's save says so).
    for (const [region, by] of Object.entries(unlocks)) {
      if (session.working.unlocked.includes(region) || !regions.includes(region)) continue;
      const raw = (await loadRawSave(by)) as { completedAt?: unknown } | null;
      if (raw && typeof raw.completedAt === "number") session.unlock(region, false);
    }
    if (session.status === "fresh" || session.status === "repaired") session.saveSoon(0);
    session.publish();
    return session;
  }

  /** For tests and the no-storage fallback: a session that is never written. */
  static memory(profile = freshProfile()): ProfileSession {
    return new ProfileSession(profile, "unwritable", []);
  }

  get profile(): Readonly<WorldProfile> {
    return this.published;
  }

  /** The working copy, for the systems that mutate it inside `change()`. */
  get live(): WorldProfile {
    return this.working;
  }

  get writable() {
    return this.status !== "unwritable";
  }

  subscribe(fn: (p: WorldProfile) => void) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  /** Mutate the profile; publish and save when `fn` says something changed (returns true or a result with ok). */
  change<T>(fn: (p: WorldProfile) => T, options: { save?: "soon" | "now" | "never" } = {}): T {
    const result = fn(this.working);
    this.working.flags = this.flags.list();
    this.publish();
    const mode = options.save ?? "soon";
    if (mode !== "never") this.saveSoon(mode === "now" ? 0 : 600);
    return result;
  }

  addFlag(flag: string) {
    if (!this.flags.add(flag)) return false;
    this.change(() => true);
    return true;
  }

  unlock(region: string, save = true) {
    if (this.working.unlocked.includes(region)) return false;
    this.working.unlocked.push(region);
    if (save) this.change(() => true);
    return true;
  }

  /** Where the next boot starts. */
  setRegion(region: string) {
    this.change(p => {
      p.region = region;
    }, { save: "now" });
  }

  private publish() {
    this.published = cloneProfile(this.working);
    for (const l of this.listeners) l(this.published);
  }

  private saveSoon(ms: number) {
    if (!this.writable) return;
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.timer = null;
      void this.write();
    }, ms);
  }

  /** Write now (and wait): before travel and on leaving. */
  async flush() {
    if (this.timer !== null) {
      window.clearTimeout(this.timer);
      this.timer = null;
      await this.write();
    } else if (this.writing) await this.writing.catch(() => undefined);
  }

  private async write(): Promise<void> {
    if (!this.writable) return;
    if (this.writing) {
      this.again = true;
      return this.writing;
    }
    this.working.savedAt = Date.now();
    const record = cloneProfile(this.working);
    this.writing = storeProfile(record)
      .then(() => {
        this.lastError = null;
      })
      .catch(error => {
        this.lastError = error instanceof Error ? error.message : String(error);
        console.warn("[world] profile save failed", error);
      })
      .finally(() => {
        this.writing = null;
        if (this.again) {
          this.again = false;
          void this.write();
        }
      });
    return this.writing;
  }

  dispose() {
    this.listeners.clear();
  }
}

export { FIRST_REGION };
