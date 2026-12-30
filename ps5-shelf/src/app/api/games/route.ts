import { sql } from "@/lib/db";
import { json, readBody, requireOwner } from "@/lib/owner";
import { parseGameInput } from "@/lib/progress";
import { mapGame } from "@/lib/rows";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const owner = await requireOwner(request);
  if (owner instanceof Response) return owner;
  const rows = await sql(
    `select id, title, platform, status, progress_pct, hours_played, trophies_earned, trophies_total,
            platinum, notes, last_played_at, created_at, updated_at
     from games where owner = $1
     order by case status
       when 'playing' then 0
       when 'paused' then 1
       when 'backlog' then 2
       when 'completed' then 3
       else 4 end, updated_at desc`,
    [owner],
  );
  return json({ games: rows.map((row) => mapGame(row as never)) });
}

export async function POST(request: Request) {
  const owner = await requireOwner(request);
  if (owner instanceof Response) return owner;
  const body = await readBody(request);
  if (body instanceof Response) return body;
  const parsed = parseGameInput(body);
  if (typeof parsed === "string") return json({ error: parsed }, 400);
  const id = crypto.randomUUID();
  const rows = await sql(
    `insert into games (
       id, owner, title, platform, status, progress_pct, hours_played,
       trophies_earned, trophies_total, platinum, notes
     ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     returning id, title, platform, status, progress_pct, hours_played, trophies_earned, trophies_total,
               platinum, notes, last_played_at, created_at, updated_at`,
    [
      id,
      owner,
      parsed.title,
      parsed.platform,
      parsed.status,
      parsed.progressPct,
      parsed.hoursPlayed,
      parsed.trophiesEarned,
      parsed.trophiesTotal,
      parsed.platinum,
      parsed.notes,
    ],
  );
  return json({ game: mapGame(rows[0] as never) }, 201);
}
