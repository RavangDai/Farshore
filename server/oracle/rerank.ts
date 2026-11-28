import { rerankConfig } from "./config.ts";

/**
 * The second stage of the Oracle's retrieval: a cross-encoder reranker.
 *
 * Hybrid search (retrieval.ts) is fast because it compares a query vector with
 * passage vectors made in advance; a cross-encoder reads the query and each
 * passage together, which is slower but judges relevance far better. So the
 * hybrid search shortlists, and the reranker orders the shortlist. Any
 * Cohere/Jina-style `/v1/rerank` endpoint works: the Kaggle notebook serves
 * BAAI/bge-reranker-v2-m3 on its GPU. Without one, the shortlist keeps its
 * hybrid order and the trace says so.
 */

export type Reranker = { label: string; score(query: string, documents: string[]): Promise<number[]> };

export function remoteReranker(config: NonNullable<ReturnType<typeof rerankConfig>>): Reranker {
  return {
    label: config.model,
    async score(query, documents) {
      const response = await fetch(config.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(config.key ? { Authorization: `Bearer ${config.key}` } : {}) },
        body: JSON.stringify({ model: config.model, query, documents, top_n: documents.length }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) throw new Error(`The reranker answered ${response.status}.`);
      const body = await response.json() as { results?: { index: number; relevance_score: number }[] };
      const scores = new Array<number>(documents.length).fill(Number.NaN);
      for (const r of body.results ?? []) if (r.index >= 0 && r.index < documents.length) scores[r.index] = r.relevance_score;
      if (scores.some(s => !Number.isFinite(s))) throw new Error("The reranker did not score every passage.");
      return scores;
    },
  };
}

type RerankState = { loader: () => Reranker | null; failedAt: number; error: string };
const STATE = Symbol.for("farshore.oracle.rerank");
const store = globalThis as unknown as Record<symbol, RerankState | undefined>;
const state: RerankState = (store[STATE] ??= { loader: () => { const c = rerankConfig(); return c ? remoteReranker(c) : null; }, failedAt: 0, error: "" });
const RETRY_MS = 60_000;

/** Tests swap in a stub (null restores the configured service). */
export function setReranker(loader: (() => Reranker | null) | null) {
  state.loader = loader ?? (() => { const c = rerankConfig(); return c ? remoteReranker(c) : null; });
  state.failedAt = 0;
  state.error = "";
}

export type RerankResult = { model: string; scores: number[] } | { model: null; note?: string };

/** Scores each document against the query, or says why it could not. */
export async function rerank(query: string, documents: string[]): Promise<RerankResult> {
  const reranker = state.loader();
  if (!reranker || !documents.length) return { model: null };
  if (state.failedAt && Date.now() - state.failedAt < RETRY_MS) return { model: null, note: "The reranker did not answer, so the shortlist kept its search order. The game tries it again in a minute." };
  try {
    const scores = await reranker.score(query, documents);
    state.failedAt = 0;
    state.error = "";
    return { model: reranker.label, scores };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message !== state.error) console.warn(`The Oracle's reranker is unavailable, so passages keep their search order: ${message}`);
    state.failedAt = Date.now();
    state.error = message;
    return { model: null, note: "The reranker stopped answering; this shortlist kept its search order." };
  }
}

export const rerankStatus = () => ({ model: rerankConfig()?.model ?? null, error: state.error, failed: !!state.failedAt });
