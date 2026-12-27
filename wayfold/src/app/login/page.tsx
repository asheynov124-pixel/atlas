"use client";

import { useState } from "react";
import { Glyph, Mark } from "@/components/Figures";
import { CREW } from "@/lib/crew";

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
        <Mark size={52} />
        <h1>Wayfold</h1>
        <label htmlFor="code">Your passcode</label>
        <input id="code" type="password" autoComplete="current-password" autoFocus value={code} onChange={(e) => setCode(e.target.value)} />
        <button className="btn go wide" type="submit" disabled={busy}>
          {busy ? "Opening…" : "Open"}
        </button>
        {err && <p className="err" role="alert">{err}</p>}
      </form>
      <ul className="folds" aria-hidden="true">
        {CREW.map((a) => (
          <li key={a.id} className={`c-${a.id}`}>
            <span className="bg" />
            <span className="still">
              <Glyph who={a.id} />
            </span>
          </li>
        ))}
      </ul>
    </main>
  );
}
