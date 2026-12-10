"use client";
// The open world's panels that take the mouse: the pack (inventory and
// ledger), a conversation, a market stall, and the shipyard. Built on the
// same liquid glass as the rest of Farshore (LiquidGlassSurface, GlassButton,
// GlassTabs), so the frost and transparency set in Settings or the pause
// menu apply here too. Each reads the WorldStore snapshot and calls the
// runtime or the region's controller; no game rule lives in React.
//
// Keyboard: Escape steps back or closes (the runtime handles it as the pause
// action); in a conversation the number keys choose and Space finishes the
// line; Tab moves through every control.

import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Amphora, Anchor, Backpack, Cable, Check, Coins, Cog, Droplet, Fish, Gem, Grape, Hammer, Lamp, Leaf, Minus, Network, Package, PenLine, Plus, Sailboat, Scroll, Shell, Shield, Ship, Volume2, VolumeX, Wheat, Wine, Wrench, X } from "lucide-react";
import type { WorldSnapshot } from "../../engine/world/core/world-store";
import type { WorldRuntime } from "../../engine/world/core/world-runtime";
import { GlassButton, GlassTabs, LiquidGlassSurface } from "../glass/liquid";
import { ALL_ITEMS, MERCHANTS, canBuy, canSell, owned, type Transaction } from "../../systems/economy/economy";
import { CATEGORY_LABEL, RARITY_LABEL, item as itemDef, type ItemCategory, type ItemDef } from "../../systems/economy/items";
import { HULL_FINISHES, SAILS, UPGRADES, choicePrice, repairCost, shipStats, type HullFinish, type SailId, type ShipChoice } from "../../systems/ship/ship";
import type { IthacaController } from "../../world/regions/ithaca/controller";

const ICONS: Record<ItemDef["icon"], typeof Wheat> = { bread: Wheat, amphora: Amphora, fish: Fish, fig: Grape, herb: Leaf, honey: Droplet, timber: Package, bronze: Cog, rope: Cable, pitch: Droplet, cloth: Sailboat, lantern: Lamp, net: Network, jar: Package, shell: Shell, wine: Wine };

export function ItemGlyph({ def, size = 22 }: { def: ItemDef; size?: number }) {
  const Icon = ICONS[def.icon] ?? Package;
  return <span className="owp-glyph" data-rarity={def.rarity} aria-hidden="true"><Icon size={size} strokeWidth={1.5} /></span>;
}

const dr = (n: number) => `${n.toLocaleString("en-GB")} dr`;

/** A fresh request id for one press: a second press of the same click is a second request, a replay of this one is refused. */
const newRequest = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

function town(runtime: WorldRuntime) {
  return runtime.controller as unknown as IthacaController | null;
}

function Panel({ title, kicker, icon, wide, onClose, children, label }: { title: ReactNode; kicker?: ReactNode; icon?: ReactNode; wide?: boolean; onClose: () => void; children: ReactNode; label: string }) {
  const ref = useRef<HTMLElement>(null);
  // Focus the panel when it opens (keyboard users land inside it).
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>("[data-autofocus], button:not([disabled])")?.focus({ preventScroll: true });
  }, []);
  return (
    <div className="owp-wrap" data-wide={wide || undefined}>
      <LiquidGlassSurface ref={ref} as="section" preset="frosted" tint="smoked" className="owp-panel" role="dialog" aria-modal="true" aria-label={label}>
        <header className="owp-head">
          {icon && <span className="owp-head-icon" aria-hidden="true">{icon}</span>}
          <div>
            {kicker && <p className="owp-kicker">{kicker}</p>}
            <h2>{title}</h2>
          </div>
          <GlassButton size="icon" variant="smoked" className="owp-close" aria-label="Close (Esc)" title="Close (Esc)" onClick={onClose}><X size={18} /></GlassButton>
        </header>
        {children}
      </LiquidGlassSurface>
    </div>
  );
}

function Wallet({ amount }: { amount: number }) {
  return <span className="owp-wallet" aria-label={`${amount} drachmae`}><Coins size={15} aria-hidden="true" />{dr(amount)}</span>;
}

function Message({ message }: { message: { ok: boolean; text: string; at: number } | null }) {
  if (!message) return <p className="owp-message" aria-live="polite" />;
  return <p key={message.at} className="owp-message" data-ok={message.ok || undefined} data-bad={!message.ok || undefined} role="status" aria-live="polite">{message.ok ? <Check size={14} aria-hidden="true" /> : <X size={14} aria-hidden="true" />}{message.text}</p>;
}

// ------------------------------------------------------------------ the pack

type PackTab = "all" | ItemCategory | "ledger";

function InventoryPanel({ snap, runtime }: { snap: WorldSnapshot; runtime: WorldRuntime }) {
  const profile = snap.profile;
  const [tab, setTab] = useState<PackTab>("all");
  const [selected, setSelected] = useState<string | null>(null);
  if (!profile) return null;
  const inv = profile.economy.inventory;
  const items = ALL_ITEMS.filter(i => (inv[i.id] ?? 0) > 0 && (tab === "all" || i.category === tab));
  const sel = selected && (inv[selected] ?? 0) > 0 ? itemDef(selected) : items[0] ?? null;
  const tabs: { id: PackTab; label: ReactNode }[] = [{ id: "all", label: "All" }, ...(Object.keys(CATEGORY_LABEL) as ItemCategory[]).map(c => ({ id: c as PackTab, label: CATEGORY_LABEL[c] })), { id: "ledger", label: "Ledger" }];
  const stats = shipStats(profile.ship);
  const stored = ALL_ITEMS.reduce((n, i) => n + (i.stored ? inv[i.id] ?? 0 : 0), 0);
  return (
    <Panel label="Your pack" title="Your pack" kicker={<>{profile.ship.name} · hold {stored} / {stats.cargo}</>} icon={<Backpack size={22} />} wide onClose={() => runtime.closePanel()}>
      <div className="owp-bar">
        <GlassTabs value={tab} options={tabs} onChange={v => setTab(v)} label="Pack sections" className="owp-tabs" />
        <Wallet amount={profile.economy.drachmae} />
      </div>
      {tab === "ledger" ? (
        <Ledger list={profile.economy.transactions} />
      ) : items.length === 0 ? (
        <p className="owp-empty">{tab === "all" ? "Your pack is empty. The stalls in the agora sell food, herbs and ship's stores." : `No ${CATEGORY_LABEL[tab as ItemCategory].toLowerCase()} yet.`}</p>
      ) : (
        <div className="owp-split">
          <ul className="owp-grid" aria-label="Items">
            {items.map(i => (
              <li key={i.id}>
                <button type="button" className="owp-cell" aria-pressed={sel?.id === i.id} onClick={() => setSelected(i.id)} data-rarity={i.rarity}>
                  <ItemGlyph def={i} />
                  <span className="owp-cell-name">{i.name}</span>
                  <span className="owp-cell-qty">×{inv[i.id]}</span>
                </button>
              </li>
            ))}
          </ul>
          {sel && (
            <article className="owp-detail" aria-live="polite">
              <div className="owp-detail-head">
                <ItemGlyph def={sel} size={30} />
                <div>
                  <h3>{sel.name}</h3>
                  <p className="owp-meta"><span data-rarity={sel.rarity}>{RARITY_LABEL[sel.rarity]}</span> · {CATEGORY_LABEL[sel.category]} · ×{inv[sel.id]} of {sel.stack}</p>
                </div>
              </div>
              <p>{sel.description}</p>
              {sel.use ? (
                <GlassButton variant="primary" size="sm" onClick={() => runtime.useItem(sel.id)}>
                  {sel.use.kind === "consume" ? "Eat (restores stamina)" : runtime.progress.lamp === "on" ? "Carried: F shades it" : "Light it (F)"}
                </GlassButton>
              ) : (
                <p className="owp-stored"><Package size={14} aria-hidden="true" />{sel.stored ?? "Stored supply: kept for the voyages ahead."}</p>
              )}
              <p className="owp-meta">Worth {dr(sel.sell)} to a merchant · bought for {dr(sel.price)}</p>
            </article>
          )}
        </div>
      )}
    </Panel>
  );
}

const TX_LABEL: Record<Transaction["kind"], string> = { buy: "Bought", sell: "Sold", grant: "Gift", upgrade: "Shipyard", repair: "Repair" };

function Ledger({ list }: { list: readonly Transaction[] }) {
  if (!list.length) return <p className="owp-empty">No exchanges yet. Every purchase, sale and gift is written here.</p>;
  return (
    <ol className="owp-ledger" aria-label="Transaction history">
      {[...list].reverse().slice(0, 40).map(t => {
        const subject = itemDef(t.subject)?.name ?? t.subject.replace(/^(upgrade|sail|hull):/, "").replace(/-/g, " ");
        return (
          <li key={t.id}>
            <span>{TX_LABEL[t.kind]}</span>
            <span>{t.qty > 1 ? `${t.qty} × ` : ""}{subject}{t.merchant ? ` · ${MERCHANTS.find(m => m.id === t.merchant)?.name ?? t.merchant}` : ""}</span>
            <span data-sign={t.amount >= 0 ? "in" : "out"}>{t.amount >= 0 ? "+" : "−"}{Math.abs(t.amount)}</span>
            <span>{t.balance}</span>
          </li>
        );
      })}
    </ol>
  );
}

// ------------------------------------------------------------------ a conversation

const VOICE_KEY = "farshore-world-voice";

function speak(text: string, on: boolean, voice?: { pitch: number; rate: number; female: boolean }) {
  const synth = typeof window !== "undefined" ? window.speechSynthesis : undefined;
  if (!synth) return;
  synth.cancel();
  if (!on) return;
  const u = new SpeechSynthesisUtterance(text);
  u.pitch = voice?.pitch ?? 1;
  u.rate = voice?.rate ?? 1;
  const voices = synth.getVoices().filter(v => v.lang.startsWith("en"));
  const pick = voices.find(v => (voice?.female ? /female|zira|hazel|susan|libby|sonia/i : /male|david|george|ryan|guy/i).test(v.name)) ?? voices[0];
  if (pick) u.voice = pick;
  synth.speak(u);
}

function DialoguePanel({ snap, runtime }: { snap: WorldSnapshot; runtime: WorldRuntime }) {
  const view = snap.dialogue;
  const [voiceOn, setVoiceOn] = useState(() => {
    try {
      return localStorage.getItem(VOICE_KEY) === "on";
    } catch {
      return false;
    }
  });
  const still = runtime.reducedMotion;
  const [shown, setShown] = useState(0);
  const line = view?.line ?? "";
  const done = still || shown >= line.length;
  // The line types out (skippable); reduced motion shows it whole.
  useEffect(() => {
    setShown(still ? line.length : 0);
    if (still) return;
    const t = window.setInterval(() => setShown(n => (n >= line.length ? n : n + 2)), 16);
    return () => window.clearInterval(t);
  }, [line, still]);
  const voice = view ? town(runtime)?.voiceOf(view.npc) : undefined;
  useEffect(() => {
    speak(line, voiceOn, voice);
  }, [line, voiceOn, voice]);
  useEffect(() => () => window.speechSynthesis?.cancel(), []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!view) return;
      if (e.code === "Space" || e.code === "Enter") {
        if (!done) {
          e.preventDefault();
          setShown(line.length);
          window.speechSynthesis?.cancel();
        }
        return;
      }
      const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
      if (!m) return;
      const r = view.replies.find(x => x.key === Number(m[1]));
      if (r?.enabled) {
        e.preventDefault();
        town(runtime)?.choose(r.id);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [view, done, line, runtime]);
  if (!view) return null;
  const toggleVoice = () => {
    const next = !voiceOn;
    setVoiceOn(next);
    try {
      localStorage.setItem(VOICE_KEY, next ? "on" : "off");
    } catch {
      /* Only this visit. */
    }
  };
  return (
    <div className="owp-talk-wrap">
      <LiquidGlassSurface as="section" preset="frosted" tint="smoked" className="owp-talk" role="dialog" aria-label={`Conversation with ${view.name}`}>
        <header className="owp-talk-head">
          <div>
            <h2>{view.name}</h2>
            <p className="owp-kicker">{view.role}</p>
          </div>
          <GlassButton size="icon" variant="smoked" aria-pressed={voiceOn} aria-label={voiceOn ? "Voice on (your browser's speech). Turn off" : "Voice off. Speak the lines aloud with your browser's speech"} title={voiceOn ? "Voice on" : "Voice off"} onClick={toggleVoice}>
            {voiceOn ? <Volume2 size={17} /> : <VolumeX size={17} />}
          </GlassButton>
          <GlassButton size="icon" variant="smoked" aria-label="Leave the conversation (Esc)" title="Leave (Esc)" onClick={() => runtime.closePanel()}><X size={17} /></GlassButton>
        </header>
        <p className="owp-line" aria-live="polite" aria-label={line}>
          <span aria-hidden="true">{line.slice(0, done ? line.length : shown)}</span>
          {!done && <button type="button" className="owp-skip" onClick={() => setShown(line.length)}>Skip <kbd>Space</kbd></button>}
        </p>
        <ol className="owp-replies" data-ready={done || undefined}>
          {view.replies.map(r => (
            <li key={r.id}>
              <button type="button" className="owp-reply" disabled={!r.enabled} onClick={() => town(runtime)?.choose(r.id)} data-autofocus={r.key === 1 || undefined}>
                <kbd>{r.key}</kbd>
                <span>{r.text}</span>
                {r.hint && <small>{r.hint}</small>}
              </button>
            </li>
          ))}
        </ol>
      </LiquidGlassSurface>
    </div>
  );
}

// ------------------------------------------------------------------ a stall

function ShopPanel({ snap, runtime }: { snap: WorldSnapshot; runtime: WorldRuntime }) {
  const shop = snap.shop;
  const profile = snap.profile;
  const [qty, setQty] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const controller = town(runtime);
  if (!shop || !profile || !controller) return null;
  const m = MERCHANTS.find(x => x.id === shop.merchant)!;
  const eco = profile.economy;
  const stock = eco.stock[m.id] ?? {};
  const list: ItemDef[] = shop.tab === "buy" ? Object.keys(m.sells).map(id => itemDef(id)!).filter(Boolean) : ALL_ITEMS.filter(i => owned(eco, i.id) > 0 && m.buys.includes(i.category));
  const q = (id: string) => qty[id] ?? 1;
  const act = (def: ItemDef) => {
    if (busy) return;
    setBusy(true);
    controller.trade(shop.tab, def.id, q(def.id), newRequest(shop.tab));
    setQty(v => ({ ...v, [def.id]: 1 }));
    window.setTimeout(() => setBusy(false), 180);
  };
  return (
    <Panel label={`${m.name}'s stall`} title={`${m.name}'s stall`} kicker={m.trade} icon={<Scroll size={22} />} wide onClose={() => runtime.closePanel()}>
      <div className="owp-bar">
        <GlassTabs value={shop.tab} options={[{ id: "buy", label: "Buy" }, { id: "sell", label: "Sell" }]} onChange={v => controller.shopTab(v)} label="Buy or sell" className="owp-tabs" />
        <Wallet amount={eco.drachmae} />
      </div>
      {list.length === 0 ? (
        <p className="owp-empty">{shop.tab === "sell" ? `${m.name} buys ${m.buys.length >= 5 ? "anything" : m.buys.map(c => CATEGORY_LABEL[c].toLowerCase()).join(" and ")}, and you have none to sell.` : "Nothing on the counter today."}</p>
      ) : (
        <ul className="owp-rows" aria-label={shop.tab === "buy" ? "For sale" : "Yours to sell"}>
          {list.map(def => {
            const n = q(def.id);
            const check = shop.tab === "buy" ? canBuy(eco, m.id, def.id, n) : canSell(eco, m.id, def.id, n);
            const unit = shop.tab === "buy" ? def.price : def.sell;
            const max = shop.tab === "buy" ? Math.max(1, Math.min(stock[def.id] ?? 0, def.stack - owned(eco, def.id))) : Math.max(1, owned(eco, def.id));
            return (
              <li key={def.id} className="owp-row" data-rarity={def.rarity}>
                <ItemGlyph def={def} />
                <div className="owp-row-text">
                  <strong>{def.name}</strong>
                  <span className="owp-meta">
                    {RARITY_LABEL[def.rarity]} · {def.use ? (def.use.kind === "consume" ? "restores stamina" : "a lamp you carry") : "stored supply"} · you have {owned(eco, def.id)}
                    {shop.tab === "buy" ? ` · ${stock[def.id] ?? 0} on the counter` : ""}
                  </span>
                  <span className="owp-desc">{def.description}</span>
                </div>
                <div className="owp-qty" role="group" aria-label={`Quantity of ${def.name}`}>
                  <button type="button" aria-label="One fewer" disabled={n <= 1} onClick={() => setQty(v => ({ ...v, [def.id]: Math.max(1, n - 1) }))}><Minus size={13} /></button>
                  <output aria-live="polite">{n}</output>
                  <button type="button" aria-label="One more" disabled={n >= max} onClick={() => setQty(v => ({ ...v, [def.id]: Math.min(max, n + 1) }))}><Plus size={13} /></button>
                </div>
                <GlassButton size="sm" variant={check.ok ? "primary" : "smoked"} disabled={!check.ok || busy} title={check.ok ? undefined : check.message} onClick={() => act(def)}>
                  {shop.tab === "buy" ? "Buy" : "Sell"} · {dr(unit * n)}
                </GlassButton>
              </li>
            );
          })}
        </ul>
      )}
      <Message message={shop.message} />
    </Panel>
  );
}

// ------------------------------------------------------------------ the shipyard

function ShipyardPanel({ snap, runtime }: { snap: WorldSnapshot; runtime: WorldRuntime }) {
  const y = snap.shipyard;
  const profile = snap.profile;
  const controller = town(runtime);
  const [name, setName] = useState(profile?.ship.name ?? "");
  const [busy, setBusy] = useState(false);
  const stats = useMemo(() => (profile ? shipStats(profile.ship) : null), [profile]);
  if (!y || !profile || !controller || !stats) return null;
  const ship = profile.ship;
  const eco = profile.economy;
  const preview = y.preview;
  const price = preview ? choicePrice(ship, preview) : null;
  const same = (c: ShipChoice) => !!preview && preview.kind === c.kind && ("id" in c ? "id" in preview && preview.id === c.id : true);
  const confirm = () => {
    if (busy) return;
    setBusy(true);
    controller.confirm(newRequest("yard"));
    window.setTimeout(() => setBusy(false), 200);
  };
  const tabs: { id: typeof y.tab; label: ReactNode }[] = [
    { id: "overview", label: "Overview" },
    { id: "upgrades", label: "Upgrades" },
    { id: "sails", label: "Sails" },
    { id: "hull", label: "Hull" },
    { id: "name", label: "Name" },
    { id: "repair", label: "Repair" },
  ];
  const option = (c: ShipChoice, title: string, text: string, swatch?: CSSProperties) => {
    const p = choicePrice(ship, c);
    const fitted = c.kind === "sail" ? ship.sail === c.id : c.kind === "hull" ? ship.hull === c.id : p.owned;
    return (
      <li key={`${c.kind}-${"id" in c ? c.id : ""}`}>
        <button type="button" className="owp-option" aria-pressed={same(c)} onClick={() => controller.preview(same(c) ? null : c)}>
          {swatch ? <i className="owp-swatch" style={swatch} aria-hidden="true" /> : <Wrench size={18} aria-hidden="true" />}
          <span className="owp-row-text">
            <strong>{title}</strong>
            <span className="owp-desc">{text}</span>
          </span>
          <span className="owp-price">{fitted ? "Fitted" : p.owned ? "Owned" : p.price ? dr(p.price) : "Free"}</span>
        </button>
      </li>
    );
  };
  return (
    <div className="owp-yard">
      <LiquidGlassSurface as="section" preset="frosted" tint="smoked" className="owp-panel owp-yard-panel" role="dialog" aria-label="Nestor's shipyard">
        <header className="owp-head">
          <span className="owp-head-icon" aria-hidden="true"><Ship size={22} /></span>
          <div>
            <p className="owp-kicker">Nestor's shipyard · drag to turn her, wheel to zoom</p>
            <h2>{ship.name}</h2>
          </div>
          {/* The purse sits in the header: the six tabs need the bar's full width. */}
          <Wallet amount={eco.drachmae} />
          <GlassButton size="icon" variant="smoked" className="owp-close" aria-label="Close (Esc)" title="Close (Esc)" onClick={() => runtime.closePanel()}><X size={18} /></GlassButton>
        </header>
        <div className="owp-bar">
          <GlassTabs value={y.tab} options={tabs} onChange={v => controller.shipTab(v)} label="Shipyard sections" className="owp-tabs owp-tabs-small" />
        </div>
        {y.tab === "overview" && (
          <div className="owp-overview">
            <dl className="owp-stats">
              <div><dt>Condition</dt><dd><meter min={0} max={100} value={ship.condition} low={50} high={85} optimum={100} />{ship.condition}%</dd></div>
              <div><dt>Hull strength</dt><dd>{stats.hull}</dd></div>
              <div><dt>Storm rating</dt><dd>{stats.storm}</dd></div>
              <div><dt>Hold</dt><dd>{stats.cargo} stores</dd></div>
              <div><dt>Sail</dt><dd>{SAILS[ship.sail].name}</dd></div>
              <div><dt>Strakes</dt><dd>{HULL_FINISHES[ship.hull].name}</dd></div>
            </dl>
            <p className="owp-note"><Anchor size={14} aria-hidden="true" />Nestor walks the length of her, knocking on planks. "{ship.condition < 85 ? "Patched, tired, afloat. A repair first, then we talk about pride." : "Sound. Now she just needs a captain worth her."}"</p>
            <p className="owp-meta">Fitted: {ship.upgrades.length ? ship.upgrades.map(id => UPGRADES.find(u => u.id === id)?.name ?? id).join(", ") : "nothing yet"}.</p>
          </div>
        )}
        {y.tab === "upgrades" && <ul className="owp-options">{UPGRADES.map(u => option({ kind: "upgrade", id: u.id }, u.name, `${u.shows}. ${u.future}.`))}</ul>}
        {y.tab === "sails" && <ul className="owp-options">{(Object.keys(SAILS) as SailId[]).map(id => option({ kind: "sail", id }, SAILS[id].name, SAILS[id].text, { background: `linear-gradient(135deg, ${SAILS[id].colour} 60%, ${SAILS[id].trim} 60%)` }))}</ul>}
        {y.tab === "hull" && <ul className="owp-options">{(Object.keys(HULL_FINISHES) as HullFinish[]).map(id => option({ kind: "hull", id }, HULL_FINISHES[id].name, HULL_FINISHES[id].text, { background: HULL_FINISHES[id].band }))}</ul>}
        {y.tab === "repair" && (
          <div className="owp-overview">
            <p>Condition {ship.condition}%. Nestor's quote to make her whole: <strong>{dr(repairCost(ship))}</strong>.</p>
            {ship.condition >= 100 ? <p className="owp-meta">Nothing to repair.</p> : option({ kind: "repair" }, "Full repair", "New planks where the old ones gave, fresh pitch along every seam. The pale patches on her side go.")}
          </div>
        )}
        {y.tab === "name" && (
          <form className="owp-name" onSubmit={e => { e.preventDefault(); controller.rename(name); }}>
            <label htmlFor="owp-ship-name">Her name, painted on the stern</label>
            <div>
              <input id="owp-ship-name" value={name} maxLength={24} autoComplete="off" spellCheck={false} onChange={e => setName(e.target.value)} onKeyDown={e => e.stopPropagation()} />
              <GlassButton type="submit" variant="primary" size="sm"><PenLine size={15} />Paint it</GlassButton>
            </div>
            <p className="owp-meta">Free. Letters, spaces, apostrophes and hyphens; 2 to 24 characters.</p>
          </form>
        )}
        {preview && price && (
          <div className="owp-confirm" role="group" aria-label="Confirm the change">
            <p>{price.owned && preview.kind !== "upgrade" ? "You own this already. Fitting it is free." : price.owned ? "Already fitted." : <>Preview on the ship. Cost <strong>{dr(price.price)}</strong>; you have {dr(eco.drachmae)}.</>}</p>
            <GlassButton variant="smoked" size="sm" onClick={() => controller.cancelPreview()}>Cancel</GlassButton>
            <GlassButton variant="primary" size="sm" disabled={busy || (price.owned && preview.kind === "upgrade") || (!price.owned && eco.drachmae < price.price)} onClick={confirm}>
              {price.owned ? "Fit" : `Pay ${dr(price.price)}`}
            </GlassButton>
          </div>
        )}
        <Message message={y.message} />
      </LiquidGlassSurface>
    </div>
  );
}

// ------------------------------------------------------------------ the layer

export function PanelLayer({ snap, runtime }: { snap: WorldSnapshot; runtime: WorldRuntime }) {
  switch (snap.panel) {
    case "inventory":
      return <InventoryPanel snap={snap} runtime={runtime} />;
    case "dialogue":
      return <DialoguePanel snap={snap} runtime={runtime} />;
    case "shop":
      return <ShopPanel snap={snap} runtime={runtime} />;
    case "shipyard":
      return <ShipyardPanel snap={snap} runtime={runtime} />;
    default:
      return null;
  }
}

export { Gem, Hammer, Shield };
