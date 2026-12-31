"use client";

import { useState } from "react";
import { showCode } from "@/lib/locker";
import * as sync from "@/lib/sync";
import { Sheet } from "./Sheet";

const when = (at: number) => {
  const min = Math.round((Date.now() - at) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} minute${min === 1 ? "" : "s"} ago`;
  const d = new Date(at);
  return d.toDateString() === new Date().toDateString() ? `at ${d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : `on ${d.toLocaleDateString([], { month: "short", day: "numeric" })}`;
};

/** Your chats on every device: turn it on, add a device, see how it's going. */
export function SyncSheet({ info, count, onToast, onClose }: { info: sync.Info; count: number; onToast: (text: string) => void; onClose: () => void }) {
  const [typed, setTyped] = useState("");
  const [wrong, setWrong] = useState("");
  const [shown, setShown] = useState(false);
  const [asking, setAsking] = useState<"off" | "delete" | null>(null);
  const [copied, setCopied] = useState<boolean>(); // false when the browser didn't allow it

  async function on(code?: string) {
    setWrong("");
    const no = await sync.turnOn(code);
    if (no) setWrong(no);
    else {
      setTyped("");
      setShown(code === undefined);
    }
  }

  async function copy() {
    const ok = !!(await navigator.clipboard?.writeText(showCode(info.code)).then(() => true, () => false));
    setCopied(ok);
    if (ok) setTimeout(() => setCopied(undefined), 1400);
    else setShown(true);
  }
  function ask(what: typeof asking) {
    setWrong("");
    setAsking(what);
  }

  if (!info.on) {
    return (
      <Sheet title="Sync your devices" onClose={onClose}>
        <div className="sync">
          <p>Keep the same chats, kept questions, notes and photos on your phone, iPad and Mac.</p>
          <p className="soft">They&apos;re locked before they leave this device, and the key stays on your devices, so the copy stored online is unreadable without it. Asking a question still sends it to Claude through Vercel, as before.</p>
          <button className="btn go wide" disabled={info.busy} onClick={() => void on()}>
            {info.busy ? "Setting up…" : "Turn on sync"}
          </button>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void on(typed);
            }}
          >
            <label htmlFor="sync-code">
              <b>Already on, on another device?</b>
              <small>Open Sync there and enter its code here.</small>
            </label>
            <input id="sync-code" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} maxLength={60} />
            <button className="btn wide" type="submit" disabled={info.busy || !typed.trim()}>
              Join with this code
            </button>
          </form>
          {wrong && (
            <p className="wrong" role="alert" ref={(el) => el?.scrollIntoView({ block: "nearest" })}>
              {wrong}
            </p>
          )}
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet title="Sync is on" onClose={onClose}>
      <div className="sync">
        <p role="status" className={info.trouble ? "wrong" : undefined}>
          {info.busy ? "Syncing…" : info.trouble ? sync.SAY[info.trouble] : `Up to date ${when(info.at)}. ${count} chat${count === 1 ? "" : "s"}.`}
        </p>
        <button className="btn wide" disabled={info.busy} onClick={() => void sync.sync("open")}>
          Sync now
        </button>

        <section>
          <b>Add a device</b>
          <small>Open Wayfold there, press the round button for the menu, then Sync, and enter this code. On an iPhone or iPad, do it inside the app on your Home Screen if that&apos;s the one you use.</small>
          {shown ? <output className="code">{showCode(info.code)}</output> : null}
          <div className="pair">
            <button className="btn" onClick={() => setShown(!shown)}>
              {shown ? "Hide code" : "Show code"}
            </button>
            <button className="btn go" onClick={() => void copy()}>
              {copied ? "Copied" : "Copy code"}
            </button>
          </div>
          {copied === false && (
            <p className="wrong" role="alert" ref={(el) => el?.scrollIntoView({ block: "nearest" })}>
              This browser didn’t allow copying. Type the code instead.
            </p>
          )}
          <small>Treat it like a key. With your passcode, it opens your chats. If you lose every device and the code, the synced copy can&apos;t be opened, so keep the code somewhere safe.</small>
        </section>

        {info.devices.length > 0 && (
          <section>
            <b>Your devices</b>
            <ul>
              {info.devices.map((d) => (
                <li key={d.id}>
                  <span>{d.id === info.me ? `${d.name} (this one)` : d.name}</span>
                  <small>sent changes {when(d.at)}</small>
                </li>
              ))}
            </ul>
          </section>
        )}

        {asking ? (
          <section className="sure">
            <p>{asking === "off" ? "This device keeps its chats but stops sending and getting changes. Your other devices carry on." : "This deletes the copy stored online and turns sync off on every device. Each one keeps the chats it has."}</p>
            <div className="pair">
              <button className="btn" onClick={() => ask(null)}>
                Cancel
              </button>
              <button
                className="btn go"
                disabled={info.busy}
                onClick={async () => {
                  setWrong("");
                  if (asking === "off") await sync.turnOff();
                  else if (!(await sync.deleteAll())) return setWrong("That didn’t work. Check your connection and try again.");
                  onToast(asking === "off" ? "Sync is off on this device." : "The synced copy is deleted.");
                  onClose();
                }}
              >
                {asking === "off" ? "Turn off here" : "Delete it"}
              </button>
            </div>
            {wrong && (
              <p className="wrong" role="alert" ref={(el) => el?.scrollIntoView({ block: "nearest" })}>
                {wrong}
              </p>
            )}
          </section>
        ) : (
          <div className="pair">
            <button className="btn" onClick={() => ask("off")}>
              Turn off here
            </button>
            <button className="btn" onClick={() => ask("delete")}>
              Delete synced copy
            </button>
          </div>
        )}
      </div>
    </Sheet>
  );
}
