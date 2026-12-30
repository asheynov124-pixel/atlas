import { sql } from "@/lib/db";
import { json, readBody, requireOwner } from "@/lib/owner";
import { addSessionHours, clampPercent, nextStatus } from "@/lib/progress";
import { clampMinutes, isDevice } from "@/lib/remote";
import { mapGame, mapSession } from "@/lib/rows";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const owner = await requireOwner(request);
  if (owner instanceof Response) return owner;
  const rows = await sql(
    `select s.id, s.game_id, g.title as game_title, s.started_at, s.ended_at, s.minutes, s.remote, s.device, s.notes
     from sessions s
     join games g on g.id = s.game_id
     where s.owner = $1
       and (
         s.ended_at is null
         or s.id in (
           select id from sessions where owner = $1 order by started_at desc limit 50
         )
       )
     order by s.started_at desc`,
    [owner],
  );
  return json({ sessions: rows.map((row) => mapSession(row as never)) });
}

export async function POST(request: Request) {
  const owner = await requireOwner(request);
  if (owner instanceof Response) return owner;
  const body = await readBody(request);
  if (body instanceof Response) return body;
  const gameId = typeof body.gameId === "string" ? body.gameId : "";
  if (gameId === "") return json({ error: "Pick a game for this session." }, 400);
  const games = await sql(
    `select id, title, platform, status, progress_pct, hours_played, trophies_earned, trophies_total,
            platinum, notes, last_played_at, created_at, updated_at
     from games where owner = $1 and id = $2`,
    [owner, gameId],
  );
  if (games.length === 0) return json({ error: "That game is not on your shelf." }, 404);

  const remote = Boolean(body.remote);
  const device = isDevice(body.device) ? body.device : remote ? "other" : "";
  const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 500) : "";
  const minutes = clampMinutes(body.minutes);
  const ended = minutes !== null;
  const id = crypto.randomUUID();

  if (!ended) {
    const open = await sql(`select id from sessions where owner = $1 and ended_at is null`, [owner]);
    if (open.length > 0) return json({ error: "Finish the open session before starting another." }, 409);
  }

  let sessionRows;
  try {
    sessionRows = await sql(
      `insert into sessions (id, owner, game_id, ended_at, minutes, remote, device, notes)
       values ($1,$2,$3, case when $4 then now() else null end, $5, $6, $7, $8)
       returning id, game_id, started_at, ended_at, minutes, remote, device, notes`,
      [id, owner, gameId, ended, minutes, remote, device, notes],
    );
  } catch {
    return json({ error: "Finish the open session before starting another." }, 409);
  }

  const game = mapGame(games[0] as never);
  const hoursPlayed = minutes !== null ? addSessionHours(game.hoursPlayed, minutes) : game.hoursPlayed;
  const progressPct =
    body.progressPct === undefined ? game.progressPct : clampPercent(body.progressPct);
  const status = nextStatus(game.status === "backlog" ? "playing" : game.status, progressPct);

  const updated = await sql(
    `update games set
       hours_played = $3, progress_pct = $4, status = $5, last_played_at = now(), updated_at = now()
     where owner = $1 and id = $2
     returning id, title, platform, status, progress_pct, hours_played, trophies_earned, trophies_total,
               platinum, notes, last_played_at, created_at, updated_at`,
    [owner, gameId, hoursPlayed, progressPct, status],
  );

  const session = mapSession({
    ...(sessionRows[0] as object),
    game_title: game.title,
  } as never);
  return json({ session, game: mapGame(updated[0] as never) }, 201);
}
