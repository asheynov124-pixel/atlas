"use client";

import { useState } from "react";
import { Mark } from "@/components/Figures";
import { Terrain, useLight } from "@/components/Terrain";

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
    <main className="map login" data-light={useLight()}>
      <Terrain />
      <form onSubmit={submit}>
        <Mark size={76} />
        <h1>Wayfold</h1>
        <p>Enter your passcode to open the map.</p>
        <input
          type="password"
          autoComplete="current-password"
          autoFocus
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="Passcode"
          aria-label="Passcode"
        />
        <button className="btn go wide" type="submit" disabled={busy}>
          {busy ? "Opening…" : "Open"}
        </button>
        {err && <p className="err" role="alert">{err}</p>}
      </form>
    </main>
  );
}
