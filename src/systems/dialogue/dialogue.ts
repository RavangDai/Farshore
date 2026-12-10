// Branching conversations, as data. No language model writes or chooses a
// line: every line and reply is authored, and every reply does something real
// (answers with a new line, opens a stall, the shipyard or the map, sets a
// flag, pays the welcome allowance, rests, saves, travels).
//
// A profile is one character's conversation: entry points chosen by
// conditions (first meeting, later visits, after a deed), nodes with the
// line they say and the replies on offer. Conditions read the game through a
// small context (flags, coin, the pack), so the runner is pure and tested in
// Node. Replies may carry a cooldown (a rumour cannot be farmed) and a
// once-only flag.

export type Condition = {
  flag?: string;
  notFlag?: string;
  /** At least one of these flags. */
  anyFlag?: readonly string[];
  item?: string;
  minDrachmae?: number;
  welcome?: boolean;
};

export type DialogueAction =
  | { do: "flag"; flag: string }
  | { do: "shop"; merchant: string; tab?: "buy" | "sell" }
  | { do: "shipyard" }
  | { do: "inspect-ship" }
  | { do: "welcome" }
  | { do: "travel"; region: string }
  | { do: "rest" }
  | { do: "save" }
  | { do: "map" }
  | { do: "controls" }
  | { do: "training"; challenge: string }
  | { do: "arcade"; view: "trials" | "oracle" };

export type Line = { text: string; when?: Condition };

export type Reply = {
  id: string;
  text: string;
  when?: Condition;
  /** Shown but disabled (with this hint) when the condition fails, instead of hidden. */
  disabledHint?: string;
  actions?: readonly DialogueAction[];
  /** The next node, or null to end the conversation. */
  next: string | null;
  /** Seconds before it can be chosen again (rumours). */
  cooldown?: number;
};

export type DialogueNode = {
  id: string;
  /** The first line whose condition holds is said; `cycle` nodes rotate through them instead. */
  lines: readonly Line[];
  cycle?: boolean;
  replies: readonly Reply[];
  /** How the speaker moves while saying it. */
  gesture?: "talk" | "yes" | "no" | "fold_arms" | "call";
};

export type DialogueProfile = {
  npc: string;
  name: string;
  role: string;
  /** First entry whose condition holds. */
  entry: readonly { node: string; when?: Condition }[];
  nodes: Readonly<Record<string, DialogueNode>>;
};

export type DialogueContext = {
  flag(flag: string): boolean;
  drachmae: number;
  owned(item: string): number;
  welcomeGranted: boolean;
  /** Seconds (the game clock) for cooldowns. */
  now: number;
};

export type ReplyView = { id: string; text: string; enabled: boolean; hint?: string; key: number };
export type DialogueView = { npc: string; name: string; role: string; node: string; line: string; gesture: DialogueNode["gesture"]; replies: ReplyView[] };

export function holds(c: Condition | undefined, ctx: DialogueContext): boolean {
  if (!c) return true;
  if (c.flag && !ctx.flag(c.flag)) return false;
  if (c.notFlag && ctx.flag(c.notFlag)) return false;
  if (c.anyFlag && !c.anyFlag.some(f => ctx.flag(f))) return false;
  if (c.item && ctx.owned(c.item) < 1) return false;
  if (c.minDrachmae !== undefined && ctx.drachmae < c.minDrachmae) return false;
  if (c.welcome !== undefined && ctx.welcomeGranted !== c.welcome) return false;
  return true;
}

/** Problems in a profile (unknown nodes, empty nodes, dead replies): the tests require none. */
export function lintProfile(p: DialogueProfile): string[] {
  const problems: string[] = [];
  for (const e of p.entry) if (!p.nodes[e.node]) problems.push(`${p.npc}: entry ${e.node} is not a node`);
  for (const node of Object.values(p.nodes)) {
    if (!node.lines.length) problems.push(`${p.npc}.${node.id}: no lines`);
    if (!node.replies.length) problems.push(`${p.npc}.${node.id}: no replies`);
    const ids = new Set<string>();
    for (const r of node.replies) {
      if (ids.has(r.id)) problems.push(`${p.npc}.${node.id}: reply ${r.id} twice`);
      ids.add(r.id);
      if (r.next !== null && !p.nodes[r.next]) problems.push(`${p.npc}.${node.id}.${r.id}: goes to unknown node ${r.next}`);
      // A reply that neither leads anywhere nor does anything would be a dead button.
      if (r.next === node.id && !r.actions?.length && !node.cycle) problems.push(`${p.npc}.${node.id}.${r.id}: loops to itself and does nothing`);
    }
    if (!node.replies.some(r => r.next === null)) problems.push(`${p.npc}.${node.id}: no way to end the conversation`);
  }
  return problems;
}

export class DialogueRunner {
  readonly profile: DialogueProfile;
  private ctx: () => DialogueContext;
  private node: DialogueNode;
  private cycles = new Map<string, number>();
  private used: Map<string, number>;
  ended = false;

  /** `used` carries reply cooldowns between conversations (the NPC remembers what they said). */
  constructor(profile: DialogueProfile, ctx: () => DialogueContext, used = new Map<string, number>(), cycles?: Map<string, number>) {
    this.profile = profile;
    this.ctx = ctx;
    this.used = used;
    if (cycles) this.cycles = cycles;
    const c = ctx();
    const entry = profile.entry.find(e => holds(e.when, c)) ?? profile.entry[profile.entry.length - 1];
    this.node = profile.nodes[entry.node];
  }

  get nodeId() {
    return this.node.id;
  }

  private line(c: DialogueContext) {
    const lines = this.node.lines.filter(l => holds(l.when, c));
    if (!lines.length) return this.node.lines[0].text;
    if (!this.node.cycle) return lines[0].text;
    const i = this.cycles.get(this.node.id) ?? 0;
    return lines[i % lines.length].text;
  }

  view(): DialogueView {
    const c = this.ctx();
    const replies: ReplyView[] = [];
    for (const r of this.node.replies) {
      const ok = holds(r.when, c);
      if (!ok && !r.disabledHint) continue;
      const last = this.used.get(`${this.node.id}.${r.id}`);
      const cooling = r.cooldown !== undefined && last !== undefined && c.now - last < r.cooldown;
      replies.push({ id: r.id, text: r.text, enabled: ok && !cooling, hint: !ok ? r.disabledHint : cooling ? "Nothing new yet. Ask again later." : undefined, key: replies.length + 1 });
    }
    return { npc: this.profile.npc, name: this.profile.name, role: this.profile.role, node: this.node.id, line: this.line(c), gesture: this.node.gesture ?? "talk", replies };
  }

  /**
   * Choose a reply. Returns the actions to perform (the caller performs them)
   * and whether the conversation goes on. A disabled or unknown reply does nothing.
   */
  choose(id: string): { actions: readonly DialogueAction[]; ended: boolean } | null {
    if (this.ended) return null;
    const v = this.view().replies.find(r => r.id === id);
    if (!v || !v.enabled) return null;
    const reply = this.node.replies.find(r => r.id === id)!;
    const c = this.ctx();
    if (reply.cooldown !== undefined) this.used.set(`${this.node.id}.${reply.id}`, c.now);
    if (reply.next === null) this.ended = true;
    else {
      const next = this.profile.nodes[reply.next];
      if (next.cycle) {
        // Arriving at a rotating node (again) shows its next variant.
        this.cycles.set(next.id, (this.cycles.get(next.id) ?? -1) + 1);
      }
      this.node = next;
    }
    return { actions: reply.actions ?? [], ended: this.ended };
  }
}
