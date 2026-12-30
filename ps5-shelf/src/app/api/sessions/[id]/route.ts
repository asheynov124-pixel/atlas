import { sql } from "@/lib/db";
import { json, readBody, requireOwner } from "@/lib/owner";
import { addSessionHours } from "@/lib/progress";
import { clampMinutes } from "@/lib/remote";
import { mapGame, mapSession } from "@/lib/rows";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: Ctx) {
  const owner = await requireOwner(request);
  if (owner instanceof Response) return owner;
  const { id } = await context.params;
  const body = await readBody(request);
  if (body instanceof Response) return body;
  const minutes = clampMinutes(body.minutes);
  if (minutes === null) return json({ error: "Enter how many minutes you played." }, 400);
  const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 500) : undefined;

  const existing = await sql<{ id: string; game_id: string; minutes: number | null; ended_at: string | null }>(
    `select id, game_id, minutes, ended_at from sessions where owner = $1 and id = $2`,
    [owner, id],
  );
  if (existing.length === 0) return json({ error: "That session is gone." }, 404);
  if (existing[0].ended_at) return json({ error: "That session is already closed." }, 400);

  const sessionRows = await sql(
    `update sessions set ended_at = now(), minutes = $3, notes = coalesce($4, notes)
     where owner = $1 and id = $2
     returning id, game_id, started_at, ended_at, minutes, remote, device, notes`,
    [owner, id, minutes, notes ?? null],
  );

  const games = await sql(
    `select id, title, platform, status, progress_pct, hours_played, trophies_earned, trophies_total,
            platinum, notes, last_played_at, created_at, updated_at
     from games where owner = $1 and id = $2`,
    [owner, existing[0].game_id],
  );
  const game = mapGame(games[0] as never);
  const updated = await sql(
    `update games set hours_played = $3, last_played_at = now(), updated_at = now()
     where owner = $1 and id = $2
     returning id, title, platform, status, progress_pct, hours_played, trophies_earned, trophies_total,
               platinum, notes, last_played_at, created_at, updated_at`,
    [owner, game.id, addSessionHours(game.hoursPlayed, minutes)],
  );

  const session = mapSession({
    ...(sessionRows[0] as object),
    game_title: game.title,
  } as never);
  return json({ session, game: mapGame(updated[0] as never) });
}
