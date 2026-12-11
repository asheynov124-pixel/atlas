"use client";

import { useState } from "react";
import { Blip } from "@/components/Glyphs";

export default function LoginPage() {
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!code.trim() || busy) return;
    setBusy(true);
    setErr("");
    const res = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ passcode: code }),
    }).catch(() => null);
    if (res?.ok) {
      window.location.href = "/";
      return;
    }
    const data = res ? ((await res.json().catch(() => ({}))) as { error?: string }) : {};
    setErr(data.error ?? "Couldn't reach Wayfold. Check your connection.");
    setBusy(false);
  }

  return (
    <main className="login">
      <form onSubmit={submit}>
        <Blip size={64} />
        <h1 className="px-h1">Wayfold</h1>
        <p className="px-lead">Enter your passcode to open the portal.</p>
        <input
          type="password"
          autoComplete="current-password"
          autoFocus
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="Passcode"
          aria-label="Passcode"
        />
        <button className="px-btn pri" type="submit" disabled={busy}>
          {busy ? "Opening…" : "Open"}
        </button>
        {err && <p className="px-small" style={{ color: "#FF8F8F", margin: 0 }}>{err}</p>}
      </form>
    </main>
  );
}
