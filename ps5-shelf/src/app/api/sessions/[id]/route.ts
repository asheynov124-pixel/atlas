import { sql } from "@/lib/db";
import { json, readBody, requireOwner } from "@/lib/owner";
import { addSessionHours, clampPercent, nextStatus } from "@/lib/progress";
import { clampMinutes } from "@/lib/remote";
import { mapGame, mapSession } from "@/lib/rows";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

async function loadGame(owner: string, gameId: string) {
  const games = await sql(
    `select id, title, platform, status, progress_pct, hours_played, trophies_earned, trophies_total,
            platinum, notes, last_played_at, created_at, updated_at
     from games where owner = $1 and id = $2`,
    [owner, gameId],
  );
  return games[0] ? mapGame(games[0] as never) : null;
}

async function saveProgress(owner: string, gameId: string, progressPct: number | undefined, hoursPlayed?: number) {
  const game = await loadGame(owner, gameId);
  if (!game) return null;
  const nextProgress = progressPct === undefined ? game.progressPct : clampPercent(progressPct);
  const status = nextStatus(game.status, nextProgress);
  const nextHours = hoursPlayed ?? game.hoursPlayed;
  const updated = await sql(
    `update games set
       hours_played = $3, progress_pct = $4, status = $5, last_played_at = now(), updated_at = now()
     where owner = $1 and id = $2
     returning id, title, platform, status, progress_pct, hours_played, trophies_earned, trophies_total,
               platinum, notes, last_played_at, created_at, updated_at`,
    [owner, gameId, nextHours, nextProgress, status],
  );
  return mapGame(updated[0] as never);
}

export async function PATCH(request: Request, context: Ctx) {
  const owner = await requireOwner(request);
  if (owner instanceof Response) return owner;
  const { id } = await context.params;
  const body = await readBody(request);
  if (body instanceof Response) return body;
  const minutes = clampMinutes(body.minutes);
  if (minutes === null) return json({ error: "Enter how many minutes you played." }, 400);
  const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 500) : undefined;
  const progressPct = body.progressPct === undefined ? undefined : clampPercent(body.progressPct);

  const existing = await sql<{
    id: string;
    game_id: string;
    minutes: number | null;
    ended_at: string | null;
    started_at: string;
    remote: boolean;
    device: string;
    notes: string;
  }>(
    `select id, game_id, minutes, ended_at, started_at, remote, device, notes
     from sessions where owner = $1 and id = $2`,
    [owner, id],
  );
  if (existing.length === 0) return json({ error: "That session is gone." }, 404);

  const game = await loadGame(owner, existing[0].game_id);
  if (!game) return json({ error: "That game is not on your shelf." }, 404);

  if (existing[0].ended_at) {
    const updatedGame = await saveProgress(owner, game.id, progressPct);
    const session = mapSession({ ...existing[0], game_title: game.title } as never);
    return json({ session, game: updatedGame ?? game });
  }

  const sessionRows = await sql(
    `update sessions set ended_at = now(), minutes = $3, notes = coalesce($4, notes)
     where owner = $1 and id = $2 and ended_at is null
     returning id, game_id, started_at, ended_at, minutes, remote, device, notes`,
    [owner, id, minutes, notes ?? null],
  );
  if (sessionRows.length === 0) {
    const updatedGame = await saveProgress(owner, game.id, progressPct);
    const closed = await sql(
      `select id, game_id, minutes, ended_at, started_at, remote, device, notes
       from sessions where owner = $1 and id = $2`,
      [owner, id],
    );
    const session = mapSession({ ...(closed[0] as object), game_title: game.title } as never);
    return json({ session, game: updatedGame ?? game });
  }

  const updatedGame = await saveProgress(
    owner,
    game.id,
    progressPct,
    addSessionHours(game.hoursPlayed, minutes),
  );
  const session = mapSession({
    ...(sessionRows[0] as object),
    game_title: game.title,
  } as never);
  return json({ session, game: updatedGame ?? game });
}
