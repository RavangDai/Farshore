import { z } from "zod/v3";
import { ThinkFilter } from "../../src/lib/delphi/grounding.ts";
import { ModelError } from "../lib/chat.ts";
import type { ModelConnection } from "../turn.ts";

/**
 * One streamed chat completion against any OpenAI-compatible server. Text
 * arrives through `onText` as the model writes it, with any private reasoning
 * removed. A service that only answers whole replies (the Colab gateway says so
 * with a 400) is asked again without streaming, and its reply arrives in one
 * piece; the caller cannot tell the difference except by the wait.
 */

type Connection = Required<Pick<ModelConnection, "url" | "model">> & Pick<ModelConnection, "key">;
export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

const delta = z.object({ choices: z.array(z.object({ delta: z.object({ content: z.string().nullish() }).passthrough().optional(), message: z.object({ content: z.string().nullish() }).passthrough().optional() }).passthrough()).min(1) });

function send(connection: Connection, body: Record<string, unknown>, signal: AbortSignal) {
  return fetch(connection.url, { method: "POST", headers: { "Content-Type": "application/json", ...(connection.key ? { Authorization: "Bearer " + connection.key } : {}) }, signal, body: JSON.stringify(body) });
}

export async function streamChat(options: { connection: Connection; messages: ChatMessage[]; maxTokens: number; temperature: number; signal: AbortSignal; onText: (text: string) => void }): Promise<{ streamed: boolean }> {
  const { connection, signal, onText } = options, think = new ThinkFilter();
  const say = (text: string) => { const out = think.push(text); if (out) onText(out); };
  const body = { model: connection.model, temperature: options.temperature, max_tokens: options.maxTokens, messages: options.messages };
  let response = await send(connection, { ...body, stream: true }, signal), streamed = true;
  if (response.status === 400 && /stream/i.test(await response.clone().text().catch(() => ""))) {
    response = await send(connection, { ...body, stream: false }, signal);
    streamed = false;
  }
  if (response.status === 429) throw new ModelError("busy", "The model is busy.");
  if (!response.ok || !response.body) throw new ModelError("provider_error", "The model service could not answer.");

  if (!/event-stream/i.test(response.headers.get("content-type") ?? "")) {
    const whole = delta.parse(await response.json());
    say(whole.choices[0].message?.content ?? "");
    const rest = think.end();
    if (rest) onText(rest);
    return { streamed: false };
  }
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const part = await reader.read();
      buffer += part.done ? decoder.decode() : decoder.decode(part.value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = part.done ? "" : lines.pop() ?? "";
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (!data || data === "[DONE]") continue;
        // A keep-alive or usage chunk has no text; one bad chunk is not the end of the answer.
        try { const c = delta.safeParse(JSON.parse(data)); if (c.success) say(c.data.choices[0].delta?.content ?? ""); } catch { /* Not JSON. */ }
      }
      if (part.done) break;
    }
  } finally { reader.releaseLock(); }
  const rest = think.end();
  if (rest) onText(rest);
  return { streamed };
}
