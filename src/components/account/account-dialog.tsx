"use client";
/**
 * The account window: sign in, create an account, recover a password, and,
 * once signed in, the account and its AI connection. One floating glass
 * dialog; the shell (app/online-shell.tsx) owns every request and state.
 */
import { Eye, EyeOff, Loader2, LogOut, RefreshCw, Trash2 } from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { GlassDialog, Segmented, Switch } from "../glass/glass";
import { providerDetails, type ModelProvider, type ModelSettings } from "../../lib/online/ai-account";
import type { OnlinePlayer } from "../../lib/online/online";
import { GlassButton, GlassInput } from "../glass/liquid";

export type AuthView = "login" | "signup" | "recover";
export type Tone = "ok" | "warn" | "err";

/** The compass rose that marks the account window. */
export function CompassEmblem({ size = 64 }: { size?: number }) {
  return <svg className="ga-compass" width={size} height={size} viewBox="-50 -50 100 100" aria-hidden="true">
    <defs>
      <linearGradient id="ga-gold" x1="0" y1="-1" x2="0" y2="1"><stop offset="0" stopColor="#fbe7b4" /><stop offset=".5" stopColor="#ddb064" /><stop offset="1" stopColor="#9e7032" /></linearGradient>
      <radialGradient id="ga-glow"><stop offset="0" stopColor="#f6d48c" stopOpacity=".55" /><stop offset="1" stopColor="#f6d48c" stopOpacity="0" /></radialGradient>
    </defs>
    <circle r="46" fill="url(#ga-glow)" />
    <circle r="27" fill="none" stroke="url(#ga-gold)" strokeWidth="1.2" strokeOpacity=".8" />
    <circle r="20" fill="none" stroke="url(#ga-gold)" strokeWidth=".7" strokeOpacity=".55" />
    <path d="M-17-17 0-5 17-17 5 0 17 17 0 5-17 17-5 0Z" fill="url(#ga-gold)" opacity=".55" />
    <path d="M0-44 6-6 44 0 6 6 0 44-6 6-44 0-6-6Z" fill="url(#ga-gold)" />
    <path d="M0-44 6-6 0 0ZM44 0 6 6 0 0ZM0 44-6 6 0 0ZM-44 0-6-6 0 0Z" fill="#7a5222" opacity=".75" />
    <circle r="3" fill="#fff3d0" />
  </svg>;
}

/** A labelled field in a recessed glass well (liquid.tsx GlassInput): the rim bends, the text stays crisp; one short line when it is wrong. */
function Field({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  return <GlassInput label={label} error={error} className="ga-field">{children}</GlassInput>;
}

function PasswordInput({ value, onChange, autoComplete, minLength, disabled, invalid, placeholder, required = true }: { value: string; onChange: (v: string) => void; autoComplete: string; minLength?: number; disabled?: boolean; invalid?: boolean; placeholder?: string; required?: boolean }) {
  const [shown, setShown] = useState(false);
  return <>
    <input type={shown ? "text" : "password"} required={required} minLength={minLength} maxLength={128} autoComplete={autoComplete} value={value} disabled={disabled} placeholder={placeholder} aria-invalid={invalid || undefined} onChange={e => onChange(e.target.value)} />
    <button type="button" className="gl-icon" onClick={() => setShown(v => !v)} aria-label={shown ? "Hide password" : "Show password"} aria-pressed={shown}>{shown ? <EyeOff size={19} strokeWidth={1.6} /> : <Eye size={19} strokeWidth={1.6} />}</button>
  </>;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type AccountDialogProps = {
  open: boolean;
  onClose: () => void;
  player: OnlinePlayer | null;
  configured: boolean;
  local: boolean;
  /** A development server's inbox on this PC, where the confirmation and reset emails wait. */
  inbox?: string;
  methods: { email: boolean; google: boolean };
  // Signing in.
  view: AuthView;
  onView: (v: AuthView) => void;
  email: string; setEmail: (v: string) => void;
  password: string; setPassword: (v: string) => void;
  displayName: string; setDisplayName: (v: string) => void;
  busy: boolean;
  message: string;
  tone: Tone;
  onSubmit: (e: FormEvent) => void;
  onGoogle: () => void;
  // Signed in.
  tab: "account" | "ai";
  onTab: (t: "account" | "ai") => void;
  saveLabel: string;
  saveTone: Tone;
  canImport: boolean;
  status: string;
  onImport: () => void;
  onRetry: () => void;
  onReload: () => void;
  onSignOut: () => void;
  // The AI connection. The online edition has none (server/lib/deployment.ts): no tab, no key.
  aiConnection?: boolean;
  settings: ModelSettings | null;
  provider: ModelProvider; setProvider: (p: ModelProvider) => void;
  model: string; setModel: (v: string) => void;
  apiKey: string; setApiKey: (v: string) => void;
  enabled: boolean; setEnabled: (v: boolean) => void;
  aiBusy: boolean;
  aiMessage: string;
  onSaveAi: (e: FormEvent) => void;
  onCheckAi: () => void;
  onRemoveAi: () => void;
};

const COPY: Record<AuthView, { title: string; lead: string; submit: string; busy: string }> = {
  login: { title: "Welcome back", lead: "Continue your voyage.", submit: "Sign in", busy: "Signing in…" },
  signup: { title: "Create an account", lead: "Keep your voyage on every device.", submit: "Create account", busy: "Creating…" },
  recover: { title: "Reset your password", lead: "We’ll email you a link to choose a new one.", submit: "Send reset link", busy: "Sending…" },
};

export function AccountDialog(p: AccountDialogProps) {
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const touch = (k: string) => setTouched(t => ({ ...t, [k]: true }));
  const switchView = (v: AuthView) => { setTouched({}); p.onView(v); };
  // A new view, or a request that went through, starts the fields fresh (the shell clears the password).
  useEffect(() => { if (p.tone === "ok") setTouched({}); }, [p.view, p.tone, p.message]);
  // The confirmation and reset emails wait in the inbox on this PC; once confirmed, there is nothing to open.
  const inboxLink = !!p.inbox && !/^Email confirmed/.test(p.message);
  const emailError = touched.email && p.email && !EMAIL.test(p.email.trim()) ? "Enter an email address like name@example.com." : touched.email && !p.email ? "Enter your email address." : "";
  const passwordError = p.view === "recover" || !touched.password ? "" : !p.password ? "Enter your password." : p.view === "signup" && p.password.length < 12 ? `Use at least 12 characters (${p.password.length} so far).` : "";
  const nameError = p.view === "signup" && touched.name && p.displayName.trim().length < 2 ? "Use at least 2 characters." : "";
  const submit = (e: FormEvent) => {
    setTouched({ email: true, password: true, name: true });
    const bad = !EMAIL.test(p.email.trim()) || (p.view !== "recover" && !p.password) || (p.view === "signup" && (p.password.length < 12 || p.displayName.trim().length < 2));
    if (bad) { e.preventDefault(); return; }
    p.onSubmit(e);
  };
  const copy = COPY[p.view];
  const title = p.player ? "Your account" : copy.title;

  return <div data-skin="cinema" className="ga-root">
    <GlassDialog open={p.open} onClose={p.onClose} title={title} label={title} width={p.player ? 500 : 420} showTitle={false} className="ga-dialog" initialFocus={p.player ? undefined : "input"}>
      <GlassButton size="icon" variant="smoked" className="ga-close" onClick={p.onClose} aria-label="Close"><svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4l12 12M16 4L4 16" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg></GlassButton>
      <div className="ga-body">
        <header className="ga-head">
          <CompassEmblem size={42} />
          <span className="ga-wordmark">FARSHORE</span>
          <h2>{title}</h2>
          {!p.player && p.view !== "login" && <p className="ga-lead">{copy.lead}</p>}
        </header>

        {p.player ? <>
          {p.aiConnection !== false && <Segmented label="Account sections" value={p.tab} onChange={p.onTab} options={[{ id: "account", label: "Account" }, { id: "ai", label: "AI connection" }]} className="ga-tabs" />}
          {p.tab === "account" || p.aiConnection === false ? <div className="ga-section">
            <div className="ga-player gl-thin"><b>{p.player.displayName}</b><small>{p.player.email}</small><span className="ga-save" data-tone={p.saveTone}><i className="gl-dot" aria-hidden="true" />{p.saveLabel}</span></div>
            <p className="ga-note">Arcade progress is saved to your account. Earlier game modes keep their progress on this device.</p>
            {p.message && <div className="gl-banner" data-tone={p.tone} role="status"><i className="gl-dot" aria-hidden="true" /><p>{p.message}</p></div>}
            <div className="ga-actions">
              {p.canImport && <GlassButton onClick={p.onImport}>Bring this device’s voyage</GlassButton>}
              {p.status === "pending" && <GlassButton onClick={p.onRetry}><RefreshCw size={16} strokeWidth={1.6} />Retry online save</GlassButton>}
              {p.status === "conflict" && <GlassButton onClick={p.onReload}>Load latest online voyage</GlassButton>}
              <GlassButton disabled={p.busy} onClick={p.onSignOut}>{p.busy ? <Loader2 size={16} className="gl-spin" /> : <LogOut size={16} strokeWidth={1.6} />}{p.busy ? "Signing out…" : "Sign out"}</GlassButton>
            </div>
          </div> : <form className="ga-section" onSubmit={p.onSaveAi}>
            <p className="ga-note">Add your provider and model. Your model writes the Oracle’s questions and the commentary.</p>
            <Field label="Provider"><select value={p.provider} onChange={e => { p.setProvider(e.target.value as ModelProvider); p.setApiKey(""); }} disabled={p.aiBusy}>{Object.entries(providerDetails).filter(([key]) => p.local || key !== "ollama").map(([key, detail]) => <option key={key} value={key}>{detail.name}</option>)}</select><svg className="gl-chev" width="12" height="8" viewBox="0 0 12 8" aria-hidden="true"><path d="M1 1.5l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg></Field>
            <Field label="Model"><input required maxLength={120} autoComplete="off" value={p.model} placeholder={providerDetails[p.provider].modelHint} onChange={e => p.setModel(e.target.value)} disabled={p.aiBusy} /></Field>
            {p.provider !== "ollama" && <Field label={p.settings?.hasKey && p.settings.provider === p.provider ? `API key · saved key ends in ${p.settings.keySuffix}` : "API key"}>
              <PasswordInput value={p.apiKey} onChange={p.setApiKey} autoComplete="off" required={!p.settings?.hasKey || p.settings.provider !== p.provider} disabled={p.aiBusy} placeholder={p.settings?.hasKey && p.settings.provider === p.provider ? "Leave empty to keep the saved key" : "Paste your provider’s API key"} />
            </Field>}
            <div className="ga-switch-row"><span>Use this connection<small>{p.provider === "ollama" ? "Ollama must be running on this computer." : "Your key is encrypted on the server and never sent back to the browser. Your provider bills the usage."}</small></span><Switch on={p.enabled} onChange={() => p.setEnabled(!p.enabled)} label="Use this connection" disabled={p.aiBusy} /></div>
            {p.aiMessage && <div className="gl-banner" role="status"><i className="gl-dot" aria-hidden="true" /><p>{p.aiMessage}</p></div>}
            <div className="ga-actions">
              <GlassButton variant="primary" type="submit" disabled={p.aiBusy}>{p.aiBusy ? "Working…" : "Save connection"}</GlassButton>
              <GlassButton disabled={p.aiBusy || !p.settings} onClick={p.onCheckAi}><RefreshCw size={16} strokeWidth={1.6} />Check</GlassButton>
              {p.settings && <button type="button" className="gl-link ga-remove" disabled={p.aiBusy} onClick={p.onRemoveAi}><Trash2 size={15} strokeWidth={1.6} />Remove</button>}
            </div>
          </form>}
        </> : <>
          {!p.configured && <div className="gl-banner" data-tone="warn" role="status"><i className="gl-dot" aria-hidden="true" /><p>Accounts are being set up. You can play on this device now.</p></div>}
          {p.configured && p.methods.google && p.view !== "recover" && <GlassButton className="ga-google" disabled={p.busy} onClick={p.onGoogle}><svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" /><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" /><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" /><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" /></svg>Continue with Google</GlassButton>}
          {(p.methods.email || !p.configured) && <form className="ga-form" onSubmit={submit} noValidate>
            {p.view === "signup" && <Field label="Display name" error={nameError}><input required minLength={2} maxLength={40} autoComplete="nickname" value={p.displayName} onBlur={() => touch("name")} onChange={e => p.setDisplayName(e.target.value)} disabled={p.busy} aria-invalid={!!nameError || undefined} /></Field>}
            <Field label="Email" error={emailError}><input type="email" required autoComplete="email" maxLength={254} value={p.email} onBlur={() => touch("email")} onChange={e => p.setEmail(e.target.value)} disabled={p.busy} aria-invalid={!!emailError || undefined} /></Field>
            {p.view !== "recover" && <Field label="Password" error={passwordError}>
              <PasswordInput value={p.password} onChange={v => { p.setPassword(v); if (p.view === "signup" && v.length >= 12) touch("password"); }} autoComplete={p.view === "signup" ? "new-password" : "current-password"} minLength={p.view === "signup" ? 12 : 1} disabled={p.busy} invalid={!!passwordError} placeholder={p.view === "signup" ? "At least 12 characters" : undefined} />
            </Field>}
            {p.message && <div className="gl-banner" data-tone={p.tone} role={p.tone === "err" ? "alert" : "status"}><i className="gl-dot" aria-hidden="true" /><p>{p.message}</p>{inboxLink && <a className="gl-link ga-inbox" href={p.inbox} target="_blank" rel="noreferrer">Open inbox</a>}</div>}
            <GlassButton variant="primary" className="ga-submit" type="submit" disabled={p.busy || !p.configured}>{p.busy ? <><Loader2 size={18} className="gl-spin" />{copy.busy}</> : copy.submit}</GlassButton>
          </form>}
          <div className="ga-links">
            {p.view === "login" ? <><button type="button" className="gl-link" onClick={() => switchView("signup")}>Create account</button><i aria-hidden="true" /><button type="button" className="gl-link" onClick={() => switchView("recover")}>Forgot password?</button></>
              : <><button type="button" className="gl-link" onClick={() => switchView("login")}>Back to sign in</button>{p.inbox && <><i aria-hidden="true" /><a className="gl-link" href={p.inbox} target="_blank" rel="noreferrer" title="Confirmation and reset emails arrive here, on this PC">Inbox on this PC</a></>}</>}
          </div>
          <GlassButton className="ga-guest" onClick={p.onClose}>Continue as guest</GlassButton>
        </>}
      </div>
    </GlassDialog>
  </div>;
}
