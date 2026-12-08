"use client";
import { useState } from "react";
import { browserDb } from "@/lib/supabase/browser";
import { PasswordField, isStandalone } from "@/components/PasswordField";

export function SignInForm({ next }: { next: string }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await browserDb().auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      setBusy(false);
      setError(error.message === "Invalid login credentials" ? "That email and password don't match." : error.message);
      return;
    }
    await fetch("/api/me/signed-in", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ standalone: isStandalone() }),
    }).catch(() => undefined);
    window.location.replace(next);
  }

  return (
    <form onSubmit={submit} className="space-y-5 rounded-card border border-hairline bg-surface p-5">
      <div className="space-y-2">
        <label htmlFor="email" className="block text-sm text-muted">
          Email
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
      <PasswordField value={password} onChange={setPassword} autoComplete="current-password" />
      {error && <p className="text-sm text-danger">{error}</p>}
      <button type="submit" disabled={busy} className="w-full rounded-card bg-accent px-4 py-3 font-medium text-bg disabled:opacity-60">
        {busy ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
