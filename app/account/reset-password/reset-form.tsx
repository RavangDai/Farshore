"use client";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { useRef, useState } from "react";
import { CompassEmblem } from "../../../src/components/account/account-dialog";
import { useGlassLight } from "../../../src/components/glass/glass";

export function PasswordReset() {
  const [password, setPassword] = useState(""), [shown, setShown] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState(""), [done, setDone] = useState(false), [touched, setTouched] = useState(false);
  const card = useRef<HTMLElement>(null);
  useGlassLight(card);
  const short = touched && password.length < 12;
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setTouched(true);
    if (password.length < 12) return;
    setBusy(true); setMessage("");
    const token = new URL(window.location.href).searchParams.get("token");
    if (!token) { setMessage("Open a valid reset link from your email first."); setBusy(false); return; }
    try {
      const r = await fetch("/api/auth", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "password", password, token }) });
      const body = await r.json();
      setMessage(body.error || body.message);
      if (r.ok) { setDone(true); setPassword(""); window.history.replaceState(null, "", "/account/reset-password"); }
    } catch { setMessage("The connection failed. Try again."); } finally { setBusy(false); }
  }
  return <main className="ga-page" data-skin="cinema">
    <section ref={card} className="gl ga-card" aria-labelledby="ga-reset-title">
      <div className="ga-body">
        <header className="ga-head"><CompassEmblem size={54} /><a className="ga-wordmark" href="/" style={{ textDecoration: "none" }}>FARSHORE</a><h2 id="ga-reset-title">Choose a new password</h2></header>
        {done ? <>
          <div className="gl-banner" data-tone="ok" role="status"><i className="gl-dot" aria-hidden="true" /><p>{message}</p></div>
          <a className="gl-btn-gold ga-submit" href="/">Return to your voyage</a>
        </> : <form className="ga-form" onSubmit={submit} noValidate>
          <label className="gl-field ga-field"><span>New password</span>
            <span className="gl-input" data-invalid={short ? "" : undefined}>
              <input type={shown ? "text" : "password"} required minLength={12} maxLength={128} autoComplete="new-password" placeholder="At least 12 characters" value={password} aria-invalid={short || undefined} onBlur={() => setTouched(true)} onChange={e => setPassword(e.target.value)} />
              <button type="button" className="gl-icon" onClick={() => setShown(v => !v)} aria-label={shown ? "Hide password" : "Show password"} aria-pressed={shown}>{shown ? <EyeOff size={19} strokeWidth={1.6} /> : <Eye size={19} strokeWidth={1.6} />}</button>
            </span>
            {short && <p className="gl-error" role="alert">Use at least 12 characters ({password.length} so far).</p>}
          </label>
          {message && <div className="gl-banner" data-tone="err" role="alert"><i className="gl-dot" aria-hidden="true" /><p>{message}</p></div>}
          <button className="gl-btn-gold ga-submit" disabled={busy}>{busy ? <><Loader2 size={18} className="gl-spin" />Updating…</> : "Update password"}</button>
          <a className="gl-link" href="/">Back to the game</a>
        </form>}
      </div>
    </section>
  </main>;
}
