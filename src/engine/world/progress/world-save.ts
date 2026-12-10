// CheckpointManager's storage: the open world's save in IndexedDB.
//
// Its own database ("farshore-open-world"), one record per region, so the
// arcade's saves (localStorage and the account database) are never touched.
// Reads validate (progress.ts parseWorldSave); a failed write reports
// "failed" to the HUD and leaves the previous record in place.
//
// Version 2 (Phase 4) adds the "profile" store: the traveller's wallet, pack,
// ship, flags and open regions (profile.ts). The upgrade only adds a store:
// every region save written by version 1 stays exactly as it was.

import type { RegionDefinition } from "../../../world/types.ts";
import { parseWorldSave, type WorldSave } from "./progress.ts";
import { PROFILE_ID, parseProfile, type WorldProfile } from "./profile.ts";

const DB = "farshore-open-world";
const STORE = "saves";
const PROFILE = "profile";
const VERSION = 2;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("IndexedDB is not available"));
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "region" });
      if (!db.objectStoreNames.contains(PROFILE)) db.createObjectStore(PROFILE, { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Could not open the save database"));
    req.onblocked = () => reject(new Error("The save database is busy in another tab"));
  });
}

function run<T>(mode: IDBTransactionMode, body: (store: IDBObjectStore) => IDBRequest<T>, storeName = STORE): Promise<T> {
  return open().then(
    db =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const req = body(tx.objectStore(storeName));
        let result: T;
        req.onsuccess = () => {
          result = req.result;
        };
        tx.oncomplete = () => {
          db.close();
          resolve(result);
        };
        tx.onerror = tx.onabort = () => {
          db.close();
          reject(tx.error ?? req.error ?? new Error("The save did not complete"));
        };
      }),
  );
}

export async function loadWorldSave(region: RegionDefinition): Promise<WorldSave | null> {
  try {
    const raw = await run("readonly", store => store.get(region.id));
    return parseWorldSave(raw, region);
  } catch (error) {
    console.warn("[world] could not read the save", error);
    return null;
  }
}

export async function storeWorldSave(save: WorldSave): Promise<void> {
  await run("readwrite", store => store.put(save));
}

/** Delete this region's save only (the pause menu's "Start the island again"). */
export async function clearWorldSave(region: RegionDefinition): Promise<void> {
  await run("readwrite", store => store.delete(region.id));
}

/** Any region's save, read without a definition (the shore's completion unlocks Ithaca). */
export async function loadRawSave(regionId: string): Promise<unknown> {
  try {
    return await run("readonly", store => store.get(regionId));
  } catch {
    return null;
  }
}

/**
 * The traveller's profile. `existed` says whether a record was there at all:
 * a fresh profile (with the starting drachmae) is made only when none was,
 * never over a record that failed to read.
 */
export async function loadProfile(regions: readonly string[]): Promise<{ profile: WorldProfile | null; existed: boolean; repaired: string[]; error?: string }> {
  try {
    const raw = await run("readonly", store => store.get(PROFILE_ID), PROFILE);
    if (raw === undefined || raw === null) return { profile: null, existed: false, repaired: [] };
    const parsed = parseProfile(raw, regions);
    return parsed ? { profile: parsed.profile, existed: true, repaired: parsed.repaired } : { profile: null, existed: true, repaired: [], error: "unreadable" };
  } catch (error) {
    return { profile: null, existed: true, repaired: [], error: error instanceof Error ? error.message : String(error) };
  }
}

export async function storeProfile(profile: WorldProfile): Promise<void> {
  await run("readwrite", store => store.put(profile), PROFILE);
}
