// The campaign's storage: its own IndexedDB database ("farshore-campaign"),
// one record per slot. Reads are validated (save.ts); a failed write leaves
// the previous record in place and reports the failure to the caller.

import { parseCampaignSave, type CampaignSave, type SaveSlot } from "./save.ts";

const DB = "farshore-campaign";
const STORE = "slots";
const VERSION = 1;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("IndexedDB is not available"));
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: "slot" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Could not open the campaign save"));
    req.onblocked = () => reject(new Error("The campaign save is busy in another tab"));
  });
}

function run<T>(mode: IDBTransactionMode, body: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    db =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const req = body(tx.objectStore(STORE));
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
          reject(tx.error ?? req.error ?? new Error("The campaign save did not complete"));
        };
      }),
  );
}

export async function loadCampaign(slot: SaveSlot): Promise<CampaignSave | null> {
  try {
    return parseCampaignSave(await run("readonly", s => s.get(slot)), slot);
  } catch (error) {
    console.warn("[campaign] could not read the save", error);
    return null;
  }
}

export async function storeCampaign(save: CampaignSave): Promise<void> {
  await run("readwrite", s => s.put(save));
}

export async function clearCampaign(slot: SaveSlot): Promise<void> {
  await run("readwrite", s => s.delete(slot));
}
