"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { coverHue, coverInitials, searchCatalog } from "@/lib/catalog";
import { STATUSES, libraryStats, trophyPercent, type GameStatus, type Platform } from "@/lib/progress";
import { CONNECT_STEPS, DEVICES, REMOTE_PLAY_LINKS, readyToConnect, type Device } from "@/lib/remote";
import type { ConsoleRecord, Game, Session } from "@/lib/types";

type Tab = "library" | "progress" | "connect";

const STATUS_LABEL: Record<GameStatus, string> = {
  backlog: "Backlog",
  playing: "Playing",
  paused: "Paused",
  completed: "Completed",
  dropped: "Dropped",
};

const emptyGame = {
  title: "",
  platform: "ps5" as Platform,
  status: "backlog" as GameStatus,
  progressPct: 0,
  hoursPlayed: 0,
  trophiesEarned: "" as string | number,
  trophiesTotal: "" as string | number,
  platinum: false,
  notes: "",
};

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  if (response.status === 204) return undefined as T;
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}

export function ShelfApp() {
  const [tab, setTab] = useState<Tab>("library");
  const [games, setGames] = useState<Game[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [consoleProfile, setConsoleProfile] = useState<ConsoleRecord>({
    nickname: "PS5",
    onlineId: "",
    restModeReady: false,
    remotePlayEnabled: false,
    notes: "",
  });
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | GameStatus>("all");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Game | null | "new">(null);
  const [sessionGame, setSessionGame] = useState<Game | null>(null);
  const [remoteGame, setRemoteGame] = useState<Game | null>(null);

  async function refresh() {
    const [gameData, sessionData, consoleData] = await Promise.all([
      api<{ games: Game[] }>("/api/games"),
      api<{ sessions: Session[] }>("/api/sessions"),
      api<{ console: ConsoleRecord }>("/api/console"),
    ]);
    setGames(gameData.games);
    setSessions(sessionData.sessions);
    setConsoleProfile(consoleData.console);
  }

  useEffect(() => {
    refresh()
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not load your shelf."))
      .finally(() => setLoading(false));
  }, []);

  const visible = useMemo(() => {
    return games.filter((game) => {
      const matchesFilter = filter === "all" || game.status === filter;
      const matchesQuery = game.title.toLowerCase().includes(query.trim().toLowerCase());
      return matchesFilter && matchesQuery;
    });
  }, [games, filter, query]);

  const stats = libraryStats(games);
  const openSession = sessions.find((session) => session.endedAt === null) ?? null;
  const playing = games.filter((game) => game.status === "playing");

  return (
    <div className="shell">
      <header className="top">
        <div className="brand">
          <div className="kicker">PS5 shelf</div>
          <h1>Your games, progress, and Remote Play.</h1>
          <p className="lede">
            Keep the library in one place, log how far you are, and start a remote session when you
            are away from the console.
          </p>
        </div>
        <div className="tabs" role="tablist" aria-label="Shelf sections">
          {(
            [
              ["library", "Library"],
              ["progress", "Progress"],
              ["connect", "Connect"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </div>
      </header>

      {error ? <p className="error">{error}</p> : null}
      {loading ? <p className="muted">Loading your shelf…</p> : null}

      {!loading && tab === "library" ? (
        <>
          <section className="stats">
            <div className="stat"><b>{stats.total}</b><span>Games on the shelf</span></div>
            <div className="stat"><b>{stats.playing}</b><span>Playing now</span></div>
            <div className="stat"><b>{stats.completed}</b><span>Completed</span></div>
            <div className="stat"><b>{stats.hours}</b><span>Hours logged</span></div>
          </section>
          <div className="toolbar">
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search your shelf"
              aria-label="Search your shelf"
            />
            <select value={filter} onChange={(event) => setFilter(event.target.value as "all" | GameStatus)}>
              <option value="all">All statuses</option>
              {STATUSES.map((status) => (
                <option key={status} value={status}>{STATUS_LABEL[status]}</option>
              ))}
            </select>
            <button className="btn primary" onClick={() => setEditing("new")}>Add game</button>
          </div>
          {visible.length === 0 ? (
            <div className="empty">
              {games.length === 0
                ? "No games yet. Add the ones you own or want to finish."
                : "Nothing matches that search."}
            </div>
          ) : (
            <div className="grid">
              {visible.map((game) => (
                <GameCard
                  key={game.id}
                  game={game}
                  onEdit={() => setEditing(game)}
                  onLog={() => setSessionGame(game)}
                  onConnect={() => {
                    if (game.status === "dropped") return;
                    setRemoteGame(game);
                    setTab("connect");
                  }}
                />
              ))}
            </div>
          )}
        </>
      ) : null}

      {!loading && tab === "progress" ? (
        <section className="split">
          <div className="panel">
            <h2>Now playing</h2>
            {playing.length === 0 ? (
              <p className="muted">Nothing is marked as playing. Open a game and set its status.</p>
            ) : (
              <div className="list">
                {playing.map((game) => (
                  <div className="row" key={game.id}>
                    <div>
                      <strong>{game.title}</strong>
                      <div className="muted">{game.progressPct}% · {game.hoursPlayed} h</div>
                      <div className="bar" style={{ marginTop: 8, width: 180 }}>
                        <i style={{ width: `${game.progressPct}%` }} />
                      </div>
                    </div>
                    <button className="btn" onClick={() => setSessionGame(game)}>Log session</button>
                  </div>
                ))}
              </div>
            )}
            {openSession ? (
              <p className="ok">Open session: {openSession.gameTitle}. Close it from Connect or log the minutes here.</p>
            ) : null}
          </div>
          <div className="panel">
            <h2>Recent sessions</h2>
            {sessions.length === 0 ? (
              <p className="muted">Sessions you log will show up here.</p>
            ) : (
              <div className="list">
                {sessions.map((session) => (
                  <div className="row" key={session.id}>
                    <div>
                      <strong>{session.gameTitle}</strong>
                      <div className="muted">
                        {session.remote ? "Remote Play" : "On the console"}
                        {session.device ? ` · ${session.device}` : ""}
                        {session.minutes !== null ? ` · ${session.minutes} min` : " · in progress"}
                      </div>
                    </div>
                    {session.endedAt === null ? (
                      <button className="btn" onClick={() => setSessionGame(games.find((g) => g.id === session.gameId) ?? null)}>
                        Finish
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      ) : null}

      {!loading && tab === "connect" ? (
        <ConnectPanel
          profile={consoleProfile}
          games={games}
          sessions={sessions}
          selected={remoteGame}
          openSession={openSession}
          onSelect={setRemoteGame}
          onSaved={async (profile) => {
            setConsoleProfile(profile);
          }}
          onStarted={refresh}
          onError={setError}
        />
      ) : null}

      {editing ? (
        <GameEditor
          game={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await refresh();
          }}
        />
      ) : null}

      {sessionGame ? (
        <SessionEditor
          game={sessionGame}
          openSession={sessions.find((session) => session.gameId === sessionGame.id && session.endedAt === null) ?? null}
          onClose={() => setSessionGame(null)}
          onSaved={async () => {
            setSessionGame(null);
            await refresh();
          }}
        />
      ) : null}
    </div>
  );
}

function GameCard({
  game,
  onEdit,
  onLog,
  onConnect,
}: {
  game: Game;
  onEdit: () => void;
  onLog: () => void;
  onConnect: () => void;
}) {
  const hue = coverHue(game.title);
  const trophies = trophyPercent(game.trophiesEarned, game.trophiesTotal);
  return (
    <article className="card">
      <div
        className="cover"
        style={{ background: `linear-gradient(145deg, hsl(${hue} 55% 28%), hsl(${(hue + 40) % 360} 60% 16%))` }}
      >
        <strong>{coverInitials(game.title)}</strong>
        <span className="badge">{game.platform === "ps5" ? "PS5" : "PS4"}</span>
      </div>
      <div className="card-body">
        <h3>{game.title}</h3>
        <div className="meta">
          <span>{STATUS_LABEL[game.status]}</span>
          <span>{game.hoursPlayed} h</span>
        </div>
        <div className="bar" aria-label={`${game.progressPct} percent complete`}>
          <i style={{ width: `${game.progressPct}%` }} />
        </div>
        <div className="meta">
          <span>{game.progressPct}% story</span>
          <span>
            {game.platinum
              ? "Platinum"
              : trophies === null
                ? "Trophies unset"
                : `${game.trophiesEarned}/${game.trophiesTotal} trophies`}
          </span>
        </div>
        <div className="card-actions">
          <button className="btn" onClick={onEdit}>Edit</button>
          <button className="btn" onClick={onLog}>Log</button>
          {game.status === "dropped" ? null : (
            <button className="btn primary" onClick={onConnect}>Connect</button>
          )}
        </div>
      </div>
    </article>
  );
}

function GameEditor({
  game,
  onClose,
  onSaved,
}: {
  game: Game | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [form, setForm] = useState(() =>
    game
      ? {
          title: game.title,
          platform: game.platform,
          status: game.status,
          progressPct: game.progressPct,
          hoursPlayed: game.hoursPlayed,
          trophiesEarned: game.trophiesEarned ?? "",
          trophiesTotal: game.trophiesTotal ?? "",
          platinum: game.platinum,
          notes: game.notes,
        }
      : emptyGame,
  );
  const [error, setError] = useState("");
  const suggestions = searchCatalog(form.title, 6);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    try {
      const payload = {
        ...form,
        trophiesEarned: form.trophiesEarned === "" ? null : Number(form.trophiesEarned),
        trophiesTotal: form.trophiesTotal === "" ? null : Number(form.trophiesTotal),
      };
      if (game) {
        await api(`/api/games/${game.id}`, { method: "PATCH", body: JSON.stringify(payload) });
      } else {
        await api("/api/games", { method: "POST", body: JSON.stringify(payload) });
      }
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save that game.");
    }
  }

  async function remove() {
    if (!game) return;
    await api(`/api/games/${game.id}`, { method: "DELETE" });
    await onSaved();
  }

  return (
    <div className="modal-back" onClick={onClose}>
      <form className="modal form" onClick={(event) => event.stopPropagation()} onSubmit={submit}>
        <h2>{game ? "Edit game" : "Add a game"}</h2>
        <div className="field">
          <label htmlFor="title">Title</label>
          <input
            id="title"
            value={form.title}
            onChange={(event) => setForm({ ...form, title: event.target.value })}
            required
          />
          {!game ? (
            <div className="suggest">
              {suggestions.map((item) => (
                <button
                  type="button"
                  key={item.title}
                  onClick={() => setForm({ ...form, title: item.title, platform: item.platform })}
                >
                  {item.title}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <div className="field">
          <label htmlFor="platform">Platform</label>
          <select
            id="platform"
            value={form.platform}
            onChange={(event) => setForm({ ...form, platform: event.target.value as Platform })}
          >
            <option value="ps5">PS5</option>
            <option value="ps4">PS4 on PS5</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="status">Status</label>
          <select
            id="status"
            value={form.status}
            onChange={(event) => setForm({ ...form, status: event.target.value as GameStatus })}
          >
            {STATUSES.map((status) => (
              <option key={status} value={status}>{STATUS_LABEL[status]}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="progress">Story progress ({form.progressPct}%)</label>
          <input
            id="progress"
            type="range"
            min={0}
            max={100}
            value={form.progressPct}
            onChange={(event) => setForm({ ...form, progressPct: Number(event.target.value) })}
          />
        </div>
        <div className="field">
          <label htmlFor="hours">Hours played</label>
          <input
            id="hours"
            type="number"
            min={0}
            step={0.1}
            value={form.hoursPlayed}
            onChange={(event) => setForm({ ...form, hoursPlayed: Number(event.target.value) })}
          />
        </div>
        <div className="field">
          <label>Trophies earned / total</label>
          <div className="toolbar">
            <input
              type="number"
              min={0}
              value={form.trophiesEarned}
              onChange={(event) => setForm({ ...form, trophiesEarned: event.target.value })}
              placeholder="Earned"
            />
            <input
              type="number"
              min={0}
              value={form.trophiesTotal}
              onChange={(event) => setForm({ ...form, trophiesTotal: event.target.value })}
              placeholder="Total"
            />
          </div>
        </div>
        <label className="checks">
          <input
            type="checkbox"
            checked={form.platinum}
            onChange={(event) => setForm({ ...form, platinum: event.target.checked })}
          />
          Platinum earned
        </label>
        <div className="field">
          <label htmlFor="notes">Notes</label>
          <textarea
            id="notes"
            rows={3}
            value={form.notes}
            onChange={(event) => setForm({ ...form, notes: event.target.value })}
          />
        </div>
        {error ? <p className="error">{error}</p> : null}
        <div className="toolbar">
          <button className="btn primary" type="submit">Save</button>
          <button className="btn ghost" type="button" onClick={onClose}>Cancel</button>
          {game ? <button className="btn danger" type="button" onClick={remove}>Remove</button> : null}
        </div>
      </form>
    </div>
  );
}

function SessionEditor({
  game,
  openSession,
  onClose,
  onSaved,
}: {
  game: Game;
  openSession: Session | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [minutes, setMinutes] = useState(60);
  const [progressPct, setProgressPct] = useState(game.progressPct);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    try {
      if (openSession) {
        await api(`/api/sessions/${openSession.id}`, {
          method: "PATCH",
          body: JSON.stringify({ minutes, notes, progressPct }),
        });
      } else {
        await api("/api/sessions", {
          method: "POST",
          body: JSON.stringify({ gameId: game.id, minutes, notes, progressPct, remote: false }),
        });
      }
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save that session.");
    }
  }

  return (
    <div className="modal-back" onClick={onClose}>
      <form className="modal form" onClick={(event) => event.stopPropagation()} onSubmit={submit}>
        <h2>Log {game.title}</h2>
        <div className="field">
          <label htmlFor="minutes">Minutes played</label>
          <input
            id="minutes"
            type="number"
            min={1}
            max={1440}
            value={minutes}
            onChange={(event) => setMinutes(Number(event.target.value))}
          />
        </div>
        <div className="field">
          <label htmlFor="session-progress">Story progress ({progressPct}%)</label>
          <input
            id="session-progress"
            type="range"
            min={0}
            max={100}
            value={progressPct}
            onChange={(event) => setProgressPct(Number(event.target.value))}
          />
        </div>
        <div className="field">
          <label htmlFor="session-notes">Notes</label>
          <textarea id="session-notes" rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} />
        </div>
        {error ? <p className="error">{error}</p> : null}
        <div className="toolbar">
          <button className="btn primary" type="submit">Save session</button>
          <button className="btn ghost" type="button" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </div>
  );
}

function ConnectPanel({
  profile,
  games,
  sessions,
  selected,
  openSession,
  onSelect,
  onSaved,
  onStarted,
  onError,
}: {
  profile: ConsoleRecord;
  games: Game[];
  sessions: Session[];
  selected: Game | null;
  openSession: Session | null;
  onSelect: (game: Game | null) => void;
  onSaved: (profile: ConsoleRecord) => Promise<void>;
  onStarted: () => Promise<void>;
  onError: (message: string) => void;
}) {
  const [form, setForm] = useState(profile);
  const [device, setDevice] = useState<Device>("phone");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const playable = games.filter((game) => game.status !== "dropped");
  const remoteSessions = sessions.filter((session) => session.remote);
  const savedProfile = [
    profile.nickname,
    profile.onlineId,
    profile.restModeReady,
    profile.remotePlayEnabled,
    profile.notes,
  ].join("\0");

  useEffect(() => {
    setForm(profile);
  }, [savedProfile]);

  async function saveProfile(event: FormEvent) {
    event.preventDefault();
    onError("");
    try {
      const data = await api<{ console: ConsoleRecord }>("/api/console", {
        method: "PUT",
        body: JSON.stringify(form),
      });
      await onSaved(data.console);
      setMessage("Console details saved.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not save the console.");
    }
  }

  async function startRemote() {
    if (!selected) {
      onError("Pick a game to play remotely.");
      return;
    }
    if (selected.status === "dropped") {
      onError("That game is marked dropped. Pick another game to play remotely.");
      return;
    }
    if (busy || openSession) return;
    setBusy(true);
    onError("");
    try {
      await api("/api/sessions", {
        method: "POST",
        body: JSON.stringify({ gameId: selected.id, remote: true, device }),
      });
      window.open(REMOTE_PLAY_LINKS.hub, "_blank", "noopener,noreferrer");
      setMessage(`Remote session started for ${selected.title}. Open PS Remote Play and choose ${form.nickname}.`);
      await onStarted();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not start the remote session.");
    } finally {
      setBusy(false);
    }
  }

  async function finishRemote() {
    if (!openSession || busy) return;
    setBusy(true);
    const minutes = Math.max(
      1,
      Math.round((Date.now() - new Date(openSession.startedAt).getTime()) / 60000),
    );
    try {
      await api(`/api/sessions/${openSession.id}`, {
        method: "PATCH",
        body: JSON.stringify({ minutes }),
      });
      setMessage(`Logged ${minutes} ${minutes === 1 ? "minute" : "minutes"} of Remote Play.`);
      await onStarted();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not end the remote session.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="split">
      <div className="panel">
        <h2>Connect remotely</h2>
        <p className="muted">
          This shelf cannot stream the PS5 itself. It keeps the console ready, starts a session, and
          hands you to Sony’s PS Remote Play app, which is the official way to play from a phone,
          tablet, PC, or Mac.
        </p>
        <p className={readyToConnect(form) ? "ok" : "muted"}>
          {readyToConnect(form)
            ? `${form.nickname} is marked ready for Remote Play.`
            : "Mark Remote Play and rest-mode wake as done once the console is set up."}
        </p>
        <div className="field">
          <label htmlFor="remote-game">Game</label>
          <select
            id="remote-game"
            value={selected?.id ?? ""}
            onChange={(event) => onSelect(playable.find((game) => game.id === event.target.value) ?? null)}
          >
            <option value="">Pick a game</option>
            {playable.map((game) => (
              <option key={game.id} value={game.id}>{game.title}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="device">This device</label>
          <select id="device" value={device} onChange={(event) => setDevice(event.target.value as Device)}>
            {DEVICES.map((item) => (
              <option key={item} value={item}>{item}</option>
            ))}
          </select>
        </div>
        <div className="toolbar">
          <button className="btn primary" type="button" onClick={startRemote} disabled={Boolean(openSession) || busy}>
            Start Remote Play
          </button>
          {openSession?.remote ? (
            <button className="btn" type="button" onClick={finishRemote} disabled={busy}>End remote session</button>
          ) : null}
        </div>
        {message ? <p className="ok">{message}</p> : null}
        <div className="links">
          <a href={REMOTE_PLAY_LINKS.windows} target="_blank" rel="noreferrer">Windows</a>
          <a href={REMOTE_PLAY_LINKS.mac} target="_blank" rel="noreferrer">Mac</a>
          <a href={REMOTE_PLAY_LINKS.ios} target="_blank" rel="noreferrer">iPhone / iPad</a>
          <a href={REMOTE_PLAY_LINKS.android} target="_blank" rel="noreferrer">Android</a>
          <a href={REMOTE_PLAY_LINKS.pcMac} target="_blank" rel="noreferrer">PC and Mac setup</a>
        </div>
        <div className="steps" style={{ marginTop: 20 }}>
          {CONNECT_STEPS.map((step, index) => (
            <div className="step" key={step.id}>
              <div className="num">{index + 1}</div>
              <div>
                <strong>{step.title}</strong>
                <p className="muted">{step.detail}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="panel">
        <h2>Your console</h2>
        <form className="form" onSubmit={saveProfile}>
          <div className="field">
            <label htmlFor="nickname">Console name</label>
            <input
              id="nickname"
              value={form.nickname}
              onChange={(event) => setForm({ ...form, nickname: event.target.value })}
            />
          </div>
          <div className="field">
            <label htmlFor="onlineId">PlayStation Online ID</label>
            <input
              id="onlineId"
              value={form.onlineId}
              onChange={(event) => setForm({ ...form, onlineId: event.target.value })}
              placeholder="Optional"
            />
          </div>
          <div className="checks">
            <label>
              <input
                type="checkbox"
                checked={form.remotePlayEnabled}
                onChange={(event) => setForm({ ...form, remotePlayEnabled: event.target.checked })}
              />
              Remote Play enabled
            </label>
            <label>
              <input
                type="checkbox"
                checked={form.restModeReady}
                onChange={(event) => setForm({ ...form, restModeReady: event.target.checked })}
              />
              Rest mode can wake from the network
            </label>
          </div>
          <div className="field">
            <label htmlFor="console-notes">Notes</label>
            <textarea
              id="console-notes"
              rows={3}
              value={form.notes}
              onChange={(event) => setForm({ ...form, notes: event.target.value })}
              placeholder="Wi-Fi name, which room the console is in, controller notes…"
            />
          </div>
          <button className="btn primary" type="submit">Save console</button>
        </form>
        <h3 style={{ marginTop: 24 }}>Remote sessions</h3>
        {remoteSessions.length === 0 ? (
          <p className="muted">Remote sessions will land here after you connect.</p>
        ) : (
          <div className="list">
            {remoteSessions.map((session) => (
              <div className="row" key={session.id}>
                <div>
                  <strong>{session.gameTitle}</strong>
                  <div className="muted">
                    {session.device || "remote"}
                    {session.minutes !== null ? ` · ${session.minutes} min` : " · in progress"}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
