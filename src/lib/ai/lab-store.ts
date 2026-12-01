// What the AI Lab keeps between visits: finished demonstration runs (their
// comparison row and their full trace) and the latency of real model calls
// made during play. Only measured values are stored; a value that is missing
// stays missing.

import type { LabRun } from "./lab.ts";
import type { RunTrace } from "./lab-trace.ts";

export const LAB_STORE_KEY = "farshore-lab-v2";
export const LAB_RUN_LIMIT = 30;
export const LATENCY_LIMIT = 120;

export type LatencySample = { at: number; ms: number; model?: string };
export type LabStore = {
  runs: LabRun[];
  traces: RunTrace[];
  latency: { commentary: LatencySample[]; oracle: LatencySample[] };
};

export const emptyLabStore = (): LabStore => ({ runs: [], traces: [], latency: { commentary: [], oracle: [] } });

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Reads the store, dropping anything malformed rather than failing. */
export function readLabStore(storage: Pick<Storage, "getItem"> | null = typeof localStorage === "undefined" ? null : localStorage): LabStore {
  try {
    const raw = storage?.getItem(LAB_STORE_KEY);
    if (!raw) return emptyLabStore();
    const v = JSON.parse(raw) as Partial<LabStore>;
    const runs = Array.isArray(v.runs) ? v.runs.filter(r => r && typeof r.trial === "string" && isNum(r.id) && isNum(r.elapsedMs)) : [];
    const traces = Array.isArray(v.traces) ? v.traces.filter(t => t && typeof t.trial === "string" && isNum(t.id) && Array.isArray(t.decisions) && Array.isArray(t.samples)) : [];
    const lat = (x: unknown): LatencySample[] => (Array.isArray(x) ? x.filter(s => s && isNum(s.at) && isNum(s.ms) && s.ms >= 0).slice(-LATENCY_LIMIT) : []);
    return { runs: runs.slice(-LAB_RUN_LIMIT), traces: traces.slice(-LAB_RUN_LIMIT), latency: { commentary: lat(v.latency?.commentary), oracle: lat(v.latency?.oracle) } };
  } catch { return emptyLabStore(); }
}

export function writeLabStore(store: LabStore, storage: Pick<Storage, "setItem"> | null = typeof localStorage === "undefined" ? null : localStorage) {
  try { storage?.setItem(LAB_STORE_KEY, JSON.stringify(store)); return true; } catch { return false; }
}

/** Keeps a finished run: its comparison row (rivals with a decision recorder only) and its trace. */
export function addLabRun(store: LabStore, run: LabRun | null, trace: RunTrace | null): LabStore {
  return { ...store, runs: run ? [...store.runs, run].slice(-LAB_RUN_LIMIT) : store.runs, traces: trace ? [...store.traces, trace].slice(-LAB_RUN_LIMIT) : store.traces };
}

export function addLatency(store: LabStore, kind: "commentary" | "oracle", samples: LatencySample[]): LabStore {
  const good = samples.filter(s => isNum(s.ms) && s.ms >= 0);
  if (!good.length) return store;
  return { ...store, latency: { ...store.latency, [kind]: [...store.latency[kind], ...good].slice(-LATENCY_LIMIT) } };
}

export function clearLabRuns(store: LabStore, trial?: string): LabStore {
  return trial ? { ...store, runs: store.runs.filter(r => r.trial !== trial), traces: store.traces.filter(t => t.trial !== trial) } : { ...store, runs: [], traces: [] };
}

/** Median and 95th percentile of a set of times, or null when there are none. */
export function percentiles(values: number[]): { median: number; p95: number; n: number } | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  return { median: s[Math.floor((s.length - 1) / 2)], p95: s[Math.min(s.length - 1, Math.ceil(s.length * 0.95) - 1)], n: s.length };
}
