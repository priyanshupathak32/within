"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { forgetKept } from "@/lib/kept";
import { api, useSubmit } from "@/lib/client";

type Mode = "login" | "signup" | "forgot" | "reset" | "verify";
const copy: Record<Mode, { title: string; button: string; done?: string }> = {
  login: { title: "Sign in", button: "Sign in" },
  signup: { title: "Create your account", button: "Create account" },
  forgot: { title: "Reset your password", button: "Email me a link", done: "If that address has an account, a reset link is on its way. It works for 1 hour." },
  reset: { title: "Choose a new password", button: "Save password", done: "Your password is changed, and you’ve been signed out everywhere. Sign in with the new one." },
  verify: { title: "Confirm your email", button: "Confirm email", done: "Your email is confirmed." },
};

export function AuthForm({ mode, token, next }: { mode: Mode; token?: string; next?: string }) {
  const { busy, error, run } = useSubmit();
  const [done, setDone] = useState(false);
  const c = copy[mode];
  // Seen only when signed out, so nothing of the last session should stay readable.
  useEffect(() => { if (mode === "login") void forgetKept(); }, [mode]);
  const keep = next ? `?next=${encodeURIComponent(next)}` : "";

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    run(async () => {
      await api(`/auth/${mode}`, "POST", token === undefined ? f : { ...f, token });
      if (mode === "login" || mode === "signup") location.assign(next ?? "/app");
      else setDone(true);
    });
  };

  return (
    <div className="auth">
      <main className="stack">
        <Link href="/" className="brand">Within</Link>
        <h1>{c.title}</h1>
        {done ? (
          <>
            <p role="status">{c.done}</p>
            <Link href={mode === "verify" ? "/app" : "/login"} className="btn">{mode === "verify" ? "Continue" : "Go to sign in"}</Link>
          </>
        ) : (
          // method=post: if scripts fail to load, a password must never end up in the address bar.
          <form className="stack" method="post" onSubmit={submit}>
            {mode === "signup" && <label><span>Name (optional)</span><input name="name" autoComplete="name" maxLength={80} /></label>}
            {["login", "signup", "forgot"].includes(mode) && (
              <label><span>Email</span><input name="email" type="email" autoComplete="username" required maxLength={254} /></label>
            )}
            {["login", "signup", "reset"].includes(mode) && (
              <label>
                <span>{mode === "login" ? "Password" : "Password, at least 10 characters"}</span>
                <input name="password" type="password" required minLength={mode === "login" ? undefined : 10} maxLength={200}
                  autoComplete={mode === "login" ? "current-password" : "new-password"} />
              </label>
            )}
            {error && <p className="error" role="alert">{error}</p>}
            {mode === "signup" && <p className="small mute">By creating an account you confirm you are 18 or over and agree to the <Link href="/terms" target="_blank">terms</Link> and <Link href="/privacy" target="_blank">privacy policy</Link>.</p>}
            <button className="btn" disabled={busy}>{busy ? "One moment…" : c.button}</button>
          </form>
        )}
        {mode === "login" && <p className="row between small"><Link href={`/signup${keep}`}>Create an account</Link><Link href="/forgot">Forgot password?</Link></p>}
        {mode === "signup" && <p className="small">Already have an account? <Link href={`/login${keep}`}>Sign in</Link></p>}
        {mode === "forgot" && !done && <p className="small"><Link href="/login">Back to sign in</Link></p>}
        {mode === "reset" && error && <p className="small"><Link href="/forgot">Ask for a new link</Link></p>}
      </main>
    </div>
  );
}
