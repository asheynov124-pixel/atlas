"use client";

import { makeBackup } from "@/lib/vault";

/** If the whole app breaks, your chats can still be got out. */
export default function Broke() {
  function backUp() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(makeBackup())], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `wayfold-backup-${new Date().toLocaleDateString("en-CA")}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
  return (
    <main className="broke" role="alert">
      <h2>Wayfold hit a problem.</h2>
      <p>Your chats are still on this device. Reloading usually fixes it. If it doesn&apos;t, back up your chats.</p>
      <div className="acts">
        <button className="btn go" onClick={() => window.location.reload()}>
          Reload
        </button>
        <button className="btn" onClick={backUp}>
          Back up chats
        </button>
      </div>
    </main>
  );
}
