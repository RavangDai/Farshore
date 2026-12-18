"use client";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { useLayoutEffect, useState } from "react";
import { CompassEmblem } from "../../../src/components/account/account-dialog";
import { applyGlassAppearance, GlassButton, GlassInput, GlassLayers, GlassLink, setGlassTier } from "../../../src/components/glass/liquid";
import { readGlassAppearance } from "../../../src/lib/glass/appearance";
import { glassTier } from "../../../src/lib/glass/presets";
import { readQualityChoice, readTransparencyChoice, reducesTransparency, resolveQuality } from "../../../src/lib/cinema/quality";
import "../../../src/styles/liquid-glass.css";
import { GAME } from "../../../src/lib/lore/names";

export function PasswordReset() {
  const [password, setPassword] = useState(""), [shown, setShown] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState(""), [done, setDone] = useState(false), [touched, setTouched] = useState(false);
  useLayoutEffect(() => {
    const lessTransparency = reducesTransparency(readTransparencyChoice(), matchMedia("(prefers-reduced-transparency: reduce)").matches);
    setGlassTier(glassTier(resolveQuality(readQualityChoice()), { lessTransparency }));
    applyGlassAppearance(readGlassAppearance());
  }, []);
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
    <section className="gl ga-card" data-lg="frosted" aria-labelledby="ga-reset-title">
      <GlassLayers preset="frosted" />
      <div className="ga-body">
        <header className="ga-head"><CompassEmblem size={54} /><a className="ga-wordmark" href="/" style={{ textDecoration: "none" }}>{GAME.title}</a><h2 id="ga-reset-title">Choose a new password</h2></header>
        {done ? <>
          <div className="gl-banner" data-tone="ok" role="status"><i className="gl-dot" aria-hidden="true" /><p>{message}</p></div>
          <GlassLink variant="primary" className="ga-submit" href="/">Return to your voyage</GlassLink>
        </> : <form className="ga-form" onSubmit={submit} noValidate>
          <GlassInput label="New password" className="ga-field" error={short ? `Use at least 12 characters (${password.length} so far).` : undefined}>
              <input type={shown ? "text" : "password"} required minLength={12} maxLength={128} autoComplete="new-password" placeholder="At least 12 characters" value={password} aria-invalid={short || undefined} onBlur={() => setTouched(true)} onChange={e => setPassword(e.target.value)} />
              <button type="button" className="gl-icon" onClick={() => setShown(v => !v)} aria-label={shown ? "Hide password" : "Show password"} aria-pressed={shown}>{shown ? <EyeOff size={19} strokeWidth={1.6} /> : <Eye size={19} strokeWidth={1.6} />}</button>
          </GlassInput>
          {message && <div className="gl-banner" data-tone="err" role="alert"><i className="gl-dot" aria-hidden="true" /><p>{message}</p></div>}
          <GlassButton type="submit" variant="primary" className="ga-submit" disabled={busy}>{busy ? <><Loader2 size={18} className="gl-spin" />Updating…</> : "Update password"}</GlassButton>
          <a className="gl-link" href="/">Back to the game</a>
        </form>}
      </div>
    </section>
  </main>;
}
