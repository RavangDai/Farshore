"use client";
import dynamic from "next/dynamic";
import { FarshoreLogo } from "../src/components/farshore-art";
import { useCallback, useEffect, useRef, useState, type ComponentType } from "react";
import { z } from "zod/v3";
import { ARCADE_PREFS, ARCADE_SAVE, readArcade } from "../src/lib/arcade/arcade";
import { mutationSchema, preferencesSchema, type AccountChip, type OnlineGame, type OnlinePlayer, type OnlineRecord, type ProgressCommand } from "../src/lib/online/online";
import { type ModelProvider, type ModelSettings } from "../src/lib/online/ai-account";
import { AccountDialog, type Tone } from "../src/components/account/account-dialog";

type Pending = z.infer<typeof mutationSchema>;
type Status = "device" | "loading" | "saved" | "saving" | "pending" | "conflict" | "expired";
type AuthView = "login" | "signup" | "recover";
type Game = ComponentType<{ online?: OnlineGame; account?: AccountChip; hosted?: boolean; arcadeOnly?: boolean }>;
function FarshoreLoading() {
  return <main className="o-loading"><h1><FarshoreLogo/></h1><span className="fs-loading-tagline">Eight Trials. One Journey Home.</span><span className="fs-loading-track" aria-hidden="true"><i/></span><p>Preparing your journey...</p></main>;
}
const ArcadeGame = dynamic(() => import("../src/ArcadeApp"), { ssr: false, loading: FarshoreLoading });
const AdviceGame = dynamic(() => import("../src/VoyageApp"), { ssr: false, loading: FarshoreLoading });
const MysteryGame = dynamic(() => import("../src/MysteryApp"), { ssr: false, loading: FarshoreLoading });
async function api(path: string, method = "GET", body?: unknown, signal?: AbortSignal) {
  const response = await fetch(path, { method, credentials: "same-origin", ...(body !== undefined ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}), signal: signal || AbortSignal.timeout(18000) });
  const data = await response.json();
  return { response, data };
}
function storedQueue(key: string): Pending[] {
  try { const value = JSON.parse(localStorage.getItem(key) || "[]"); return z.array(mutationSchema).max(64).parse(value); } catch { return []; }
}

/**
 * `hosted`: the online edition (FARSHORE_DEPLOYMENT_MODE=online), which has no AI features: only the arcade, and no AI connection.
 * `arcadeOnly`: FARSHORE ARCADE (=arcade), hosted as well, and for guests: no sign-in, so the voyage stays on this device.
 */
export function OnlineShell({ hosted = false, arcadeOnly = false }: { hosted?: boolean; arcadeOnly?: boolean }) {
  const [player, setPlayer] = useState<OnlinePlayer | null>(null), [sessionReady, setSessionReady] = useState(false), [configured, setConfigured] = useState(false), [local, setLocal] = useState(false), [inbox, setInbox] = useState<string | undefined>(), [methods, setMethods] = useState({ email: true, google: false });
  const [GameComponent, setGameComponent] = useState<Game | null>(null), [mode, setMode] = useState("arcade");
  const [initial, setInitial] = useState<OnlineRecord | null>(null), [gameReady, setGameReady] = useState(false), [gameKey, setGameKey] = useState(0);
  const [status, setStatus] = useState<Status>("loading"), [saveError, setSaveError] = useState(""), [cacheError, setCacheError] = useState("");
  const [accountOpen, setAccountOpen] = useState(false), [accountTab, setAccountTab] = useState<"account" | "ai">("account"), [authView, setAuthView] = useState<AuthView>("login");
  const [email, setEmail] = useState(""), [password, setPassword] = useState(""), [displayName, setDisplayName] = useState(""), [authBusy, setAuthBusy] = useState(false), [authMessage, setAuthMessage] = useState(""), [authTone, setAuthTone] = useState<Tone>("warn");
  const [settings, setSettings] = useState<ModelSettings | null>(null), [provider, setProvider] = useState<ModelProvider>("openai"), [model, setModel] = useState(""), [apiKey, setApiKey] = useState(""), [enabled, setEnabled] = useState(true), [aiBusy, setAiBusy] = useState(false), [aiMessage, setAiMessage] = useState("");
  const record = useRef<OnlineRecord | null>(null), queue = useRef<Pending[]>([]), flushing = useRef(false), generation = useRef(0), active = useRef<AbortController | null>(null);
  const storageKey = player ? `farshore-online:${player.id}` : "farshore-guest", pendingKey = `${storageKey}:pending`;
  const persist = useCallback(() => { try { localStorage.setItem(pendingKey, JSON.stringify(queue.current)); setCacheError(""); } catch { setCacheError("This device cannot keep pending saves after reload. Keep this tab open until the voyage is saved."); } }, [pendingKey]);

  const flush = useCallback(async () => {
    if (!player || flushing.current || !record.current) return;
    const token = generation.current;
    flushing.current = true;
    try {
      while (queue.current.length && token === generation.current) {
        setStatus("saving"); setSaveError("");
        const controller = new AbortController(); active.current = controller;
        const result = await api("/api/account", "POST", queue.current[0], AbortSignal.any([controller.signal, AbortSignal.timeout(18000)]));
        if (token !== generation.current) return;
        if (!result.response.ok) {
          setStatus(result.response.status === 401 ? "expired" : result.data.code === "revision_conflict" ? "conflict" : "pending");
          setSaveError(result.data.error || "The voyage has not been saved online. Retry when the connection returns.");
          if (result.data.record) record.current = result.data.record;
          return;
        }
        record.current = result.data.record; queue.current.shift(); persist();
      }
      if (token === generation.current) setStatus("saved");
    } catch {
      if (token === generation.current) { setStatus("pending"); setSaveError("The connection failed. This voyage is still on this device. Retry the online save."); }
    } finally { if (token === generation.current) { flushing.current = false; active.current = null; } }
  }, [player, persist]);
  const enqueue = useCallback((command: ProgressCommand) => {
    if (!record.current || !player) return;
    if (queue.current.length >= 64) { setSaveError("There are too many pending saves. Retry saving before starting another round."); setStatus("pending"); return; }
    queue.current.push({ requestId: crypto.randomUUID(), expectedRevision: record.current.revision + queue.current.length, command });
    persist();
    if (status !== "conflict" && status !== "expired") void flush();
  }, [player, persist, status, flush]);

  useEffect(() => {
    let alive = true;
    // The earlier modes are played against a language model, so the online edition has the arcade alone.
    const params = new URLSearchParams(window.location.search), selected = hosted ? "arcade" : params.has("voyage") ? "voyage" : params.has("mystery") ? "mystery" : "arcade";
    setMode(selected);
    setGameComponent(() => (selected === "voyage" ? AdviceGame : selected === "mystery" ? MysteryGame : ArcadeGame) as Game);
    // FARSHORE ARCADE has no accounts: nothing to ask the server, and the guest's voyage is on this device.
    if (arcadeOnly) { setSessionReady(true); return () => { generation.current++; active.current?.abort(); }; }
    const note = params.get("auth"), linkError = params.get("error");
    const googleNotes: Record<string, string> = { access_denied: "Google sign-in was cancelled.", account_not_linked: "This email has a Farshore account that isn't confirmed yet. Confirm it from your email, then continue with Google." };
    if (note || linkError) { setAccountOpen(true); setAuthTone(note === "confirmed" && !linkError ? "ok" : "err"); setAuthMessage(note === "google" ? googleNotes[linkError || ""] || "Google sign-in didn't finish. Try again." : note === "confirmed" && !linkError ? "Email confirmed. You can sign in." : "That link is unavailable or expired. Sign in or request a new reset link."); }
    void api("/api/auth/session").then(({ response, data }) => {
      if (!alive) return;
      if (!response.ok) { setAuthTone("err"); setAuthMessage(data.error); setConfigured(true); }
      else { setPlayer(data.player); setConfigured(data.configured); setLocal(data.local); setMethods(data.methods); setInbox(data.inbox); }
      setSessionReady(true);
    }).catch(() => { if (alive) { setSessionReady(true); setAuthTone("warn"); setAuthMessage("The sign-in service could not be reached. You can still play on this device."); } });
    return () => { alive = false; generation.current++; active.current?.abort(); };
  }, []);
  useEffect(() => {
    if (!sessionReady) return;
    generation.current++; active.current?.abort(); flushing.current = false; setGameReady(false);
    if (!player) { queue.current = []; record.current = null; setInitial(null); setStatus("device"); setGameReady(true); return; }
    const token = generation.current;
    void (async () => {
      setStatus("loading");
      try {
        const result = await api("/api/account");
        if (token !== generation.current) return;
        if (!result.response.ok) throw new Error(result.data.error || "Online saving is unavailable.");
        record.current = result.data.record; queue.current = storedQueue(pendingKey);
        if (queue.current.length) await flush(); else setStatus("saved");
        if (token !== generation.current) return;
        const loaded = record.current!;
        let save = loaded.save, preferences = loaded.preferences;
        if (queue.current.length) {
          try { save = readArcade(localStorage.getItem(`${storageKey}:voyage`)) || save; preferences = preferencesSchema.parse(JSON.parse(localStorage.getItem(`${storageKey}:preferences`) || JSON.stringify(preferences))); } catch { /* Use the valid online record. */ }
        }
        setInitial({ ...loaded, save, preferences }); setGameReady(true);
      } catch (error) { if (token === generation.current) { setSaveError(error instanceof Error ? error.message : "Online saving is unavailable."); setStatus("pending"); } }
    })();
    return () => { generation.current++; active.current?.abort(); };
    // The account identity owns this bootstrap. Saving does not restart a round.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionReady, player?.id, gameKey]);
  useEffect(() => {
    if (!player) return;
    const retry = () => { if (queue.current.length && status === "pending") void flush(); };
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [player, status, flush]);

  function openAccount(tab: "account" | "ai" = "account") {
    window.dispatchEvent(new Event("farshore:account-open")); setAccountTab(hosted ? "account" : tab); setAccountOpen(true);
  }
  function closeAccount() { setAccountOpen(false); setPassword(""); setApiKey(""); }
  async function authenticate(event: React.FormEvent) {
    event.preventDefault(); setAuthBusy(true); setAuthMessage("");
    try {
      const body = authView === "signup" ? { action: "signup", email, password, displayName } : authView === "recover" ? { action: "recover", email } : { action: "login", email, password };
      const result = await api("/api/auth", "POST", body);
      setPassword("");
      if (!result.response.ok) { setAuthTone("err"); setAuthMessage(result.data.error); }
      else if (result.data.player) window.location.assign("/");
      else { setAuthTone("ok"); setAuthMessage(result.data.message); if (authView === "signup") setAuthView("login"); }
    } catch { setAuthTone("err"); setAuthMessage("The connection failed. Try again."); } finally { setAuthBusy(false); }
  }
  async function signInWithGoogle() {
    setAuthBusy(true); setAuthMessage("");
    try {
      const result = await api("/api/auth", "POST", { action: "google" });
      // Stay busy while the browser leaves for Google.
      if (result.response.ok) { window.location.assign(result.data.url); return; }
      setAuthTone("err"); setAuthMessage(result.data.error);
    } catch { setAuthTone("err"); setAuthMessage("The connection failed. Try again."); }
    setAuthBusy(false);
  }
  async function signOut() {
    if (queue.current.length && !window.confirm("Sign out with unsaved changes? They will be retried when you sign in again on this device.")) return;
    generation.current++; active.current?.abort(); setAuthBusy(true);
    try { const result = await api("/api/auth", "POST", { action: "logout" }); if (!result.response.ok) { setAuthTone("err"); setAuthMessage(result.data.error); return; } window.location.assign("/"); }
    catch { setAuthTone("err"); setAuthMessage("Sign-out failed. Try again."); } finally { setAuthBusy(false); }
  }
  async function reloadVoyage() {
    if (queue.current.length && !window.confirm("Load the latest online voyage? Pending changes from this tab will be discarded.")) return;
    generation.current++; active.current?.abort(); queue.current = []; persist(); setSaveError(""); setGameKey(k => k + 1); closeAccount();
  }
  async function retrySaving() { if (!record.current) { setGameKey(k => k + 1); return; } await flush(); if (!queue.current.length && record.current && !gameReady) { setInitial(record.current); setGameReady(true); } }
  async function importDeviceVoyage() {
    if (!record.current || record.current.save.started || queue.current.length) return;
    let save, preferences;
    try { save = readArcade(localStorage.getItem(ARCADE_SAVE)); preferences = preferencesSchema.parse(JSON.parse(localStorage.getItem(ARCADE_PREFS) || "null")); }
    catch { setAuthTone("warn"); setAuthMessage("No compatible device voyage was found."); return; }
    if (!save?.started) { setAuthTone("warn"); setAuthMessage("No device voyage has been started."); return; }
    enqueue({ type: "import", save, preferences }); await flush();
    if (!queue.current.length) { setGameKey(k => k + 1); setAuthTone("ok"); setAuthMessage("Your device voyage is saved to this account."); }
  }
  useEffect(() => {
    if (!accountOpen || accountTab !== "ai" || !player || hosted) return;
    let alive = true; setAiBusy(true); setAiMessage(""); setApiKey("");
    void api("/api/ai-settings").then(({ response, data }) => {
      if (!alive) return;
      if (!response.ok) { setAiMessage(data.error); return; }
      const next: ModelSettings | null = data.settings; setSettings(next); setProvider(next?.provider || "openai"); setModel(next?.model || ""); setEnabled(next?.enabled ?? true);
    }).catch(() => { if (alive) setAiMessage("The connection settings could not be loaded."); }).finally(() => { if (alive) setAiBusy(false); });
    return () => { alive = false; };
  }, [accountOpen, accountTab, player]);
  async function saveAi(event: React.FormEvent) {
    event.preventDefault(); setAiBusy(true); setAiMessage("");
    try { const result = await api("/api/ai-settings", "POST", { provider, model, apiKey, enabled }); if (!result.response.ok) setAiMessage(result.data.error); else { setSettings(result.data.settings); setApiKey(""); setAiMessage("Connection saved. Check it before preparing a rival."); } }
    catch { setAiMessage("The settings could not be saved. Try again."); } finally { setAiBusy(false); }
  }
  async function checkAi() {
    setAiBusy(true); setAiMessage("");
    try { const result = await api("/api/arcade"); setAiMessage(result.data.message || result.data.error || "The connection could not be checked."); }
    catch { setAiMessage("The provider could not be reached."); } finally { setAiBusy(false); }
  }
  async function removeAi() {
    if (!window.confirm("Remove your saved AI connection and API key?")) return;
    setAiBusy(true);
    try { const result = await api("/api/ai-settings", "DELETE", {}); if (!result.response.ok) setAiMessage(result.data.error); else { setSettings(null); setApiKey(""); setModel(""); setAiMessage("The connection has been removed."); } }
    catch { setAiMessage("The connection could not be removed."); } finally { setAiBusy(false); }
  }
  const gameOnline: OnlineGame | undefined = player && initial && mode === "arcade" ? { initialSave: initial.save, initialPreferences: initial.preferences, storageKey, playerId: player.id, command: enqueue } : undefined;
  const label = mode !== "arcade" ? "Earlier mode · saved on this device" : ({ device: "Saved on this device", loading: "Loading your voyage", saved: "Saved to your account", saving: "Saving your voyage...", pending: "Online save pending", conflict: "Another device changed this voyage", expired: "Sign in again to save" } as const)[status];
  // The arcade shows the account as a chip in its own chrome, so it fills the
  // window like a game. Earlier modes keep the bar. Wrapped, so the click event
  // is never passed as openAccount's tab.
  const account: AccountChip | undefined = mode === "arcade" && !arcadeOnly ? { name: player?.displayName ?? null, status, label, open: () => openAccount() } : undefined;
  const showBar = mode !== "arcade" || !gameReady;

  return <div className={"o-shell" + (mode === "arcade" ? " o-shell-fixed" : "")} data-skin={mode === "arcade" ? "cinema" : undefined}>
    {showBar && <header className="o-account-bar"><span className="o-wordmark">FARSHORE <small>{arcadeOnly ? "ARCADE" : "ONLINE"}</small></span><span className={`o-save-status o-${status}`} role="status"><i/>{label}</span>{!arcadeOnly && <button className="o-account-button" onClick={() => openAccount()}>{player ? player.displayName : "Sign in"}<span aria-hidden="true">↗</span></button>}</header>}
    <div className="o-game" inert={accountOpen}>{gameReady && GameComponent ? <GameComponent key={`${player?.id || "guest"}:${gameKey}:${mode}`} online={gameOnline} account={account} hosted={hosted} arcadeOnly={arcadeOnly}/> :<main className="o-loading"><h1><FarshoreLogo/></h1><span className="fs-loading-tagline">Eight Trials. One Journey Home.</span><span className="fs-loading-track" aria-hidden="true"><i/></span><p>{saveError || "Loading your voyage..."}</p>{saveError && <button className="a-btn" onClick={() => setGameKey(k => k + 1)}>Try again</button>}</main>}</div>
    {(saveError || cacheError) && <aside className="o-save-notice" role="status"><p>{saveError || cacheError}</p>{status === "conflict" ? <button onClick={() => void reloadVoyage()}>Load latest online voyage</button> : status === "expired" ? <button onClick={() => openAccount()}>Sign in again</button> : player ? <button onClick={() => void retrySaving()}>Retry save</button> : null}</aside>}
    {!arcadeOnly && <AccountDialog open={accountOpen} onClose={closeAccount} player={player} configured={configured || !sessionReady} local={local} inbox={inbox} methods={methods}
      view={authView} onView={v => { setAuthView(v); setPassword(""); setAuthMessage(""); }} email={email} setEmail={setEmail} password={password} setPassword={setPassword} displayName={displayName} setDisplayName={setDisplayName}
      busy={authBusy} message={authMessage} tone={authTone} onSubmit={e => void authenticate(e)} onGoogle={() => void signInWithGoogle()}
      tab={accountTab} onTab={setAccountTab} saveLabel={label} saveTone={status === "saved" ? "ok" : status === "pending" || status === "conflict" || status === "expired" ? "warn" : "ok"} status={status}
      canImport={!!initial && !initial.save.started} onImport={() => void importDeviceVoyage()} onRetry={() => void retrySaving()} onReload={() => void reloadVoyage()} onSignOut={() => void signOut()}
      aiConnection={!hosted} settings={settings} provider={provider} setProvider={setProvider} model={model} setModel={setModel} apiKey={apiKey} setApiKey={setApiKey} enabled={enabled} setEnabled={setEnabled}
      aiBusy={aiBusy} aiMessage={aiMessage} onSaveAi={e => void saveAi(e)} onCheckAi={() => void checkAi()} onRemoveAi={() => void removeAi()} />}
  </div>;
}
