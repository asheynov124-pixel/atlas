"use client";
import { useState } from "react";
import { browserDb } from "@/lib/supabase/browser";
import { PasswordField, isStandalone } from "@/components/PasswordField";

export function SetupForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < 10) {
      setError("Use at least 10 characters (the iPhone's suggested strong password is ideal).");
      return;
    }
    setBusy(true);
    const res = await fetch("/api/setup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: email.trim(), password, code: code.trim() }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setBusy(false);
      setError(body.error ?? "Setup failed.");
      return;
    }
    const { error } = await browserDb().auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      setBusy(false);
      setError(`Account created, but sign-in failed: ${error.message}. Try the sign-in page.`);
      return;
    }
    await fetch("/api/me/signed-in", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ standalone: isStandalone() }),
    }).catch(() => undefined);
    window.location.replace("/");
  }

  return (
    <form onSubmit={submit} className="space-y-5 rounded-card border border-hairline bg-surface p-5">
      <div className="space-y-2">
        <label htmlFor="email" className="block text-sm text-muted">
          Your email (the one Kept sends alerts to)
        </label>
        <input
          id="email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="w-full rounded-card border border-hairline bg-bg px-4 py-3 text-ink"
        />
      </div>
      <PasswordField value={password} onChange={setPassword} autoComplete="new-password" label="Choose a password" />
      <div className="space-y-2">
        <label htmlFor="code" className="block text-sm text-muted">
          Setup code (from Claude Code)
        </label>
        <input
          id="code"
          name="code"
          autoComplete="one-time-code"
          autoCapitalize="none"
          autoCorrect="off"
          required
          value={code}
          onChange={(e) => setCode(e.target.value)}
          className="w-full rounded-card border border-hairline bg-bg px-4 py-3 text-ink"
        />
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}
      <button type="submit" disabled={busy} className="w-full rounded-card bg-accent px-4 py-3 font-medium text-bg disabled:opacity-60">
        {busy ? "Creating your account…" : "Create account"}
      </button>
    </form>
  );
}
