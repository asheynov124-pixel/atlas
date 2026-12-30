import { sql } from "@/lib/db";
import { json, readBody, requireOwner } from "@/lib/owner";
import { parseGameInput } from "@/lib/progress";
import { mapGame } from "@/lib/rows";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

async function loadGame(owner: string, id: string) {
  const rows = await sql(
    `select id, title, platform, status, progress_pct, hours_played, trophies_earned, trophies_total,
            platinum, notes, last_played_at, created_at, updated_at
     from games where owner = $1 and id = $2`,
    [owner, id],
  );
  return rows[0] ? mapGame(rows[0] as never) : null;
}

export async function PATCH(request: Request, context: Ctx) {
  const owner = await requireOwner(request);
  if (owner instanceof Response) return owner;
  const { id } = await context.params;
  const current = await loadGame(owner, id);
  if (!current) return json({ error: "That game is not on your shelf." }, 404);
  const body = await readBody(request);
  if (body instanceof Response) return body;
  const parsed = parseGameInput(body, current);
  if (typeof parsed === "string") return json({ error: parsed }, 400);
  const rows = await sql(
    `update games set
       title = $3, platform = $4, status = $5, progress_pct = $6, hours_played = $7,
       trophies_earned = $8, trophies_total = $9, platinum = $10, notes = $11, updated_at = now()
     where owner = $1 and id = $2
     returning id, title, platform, status, progress_pct, hours_played, trophies_earned, trophies_total,
               platinum, notes, last_played_at, created_at, updated_at`,
    [
      owner,
      id,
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
  return json({ game: mapGame(rows[0] as never) });
}

export async function DELETE(request: Request, context: Ctx) {
  const owner = await requireOwner(request);
  if (owner instanceof Response) return owner;
  const { id } = await context.params;
  const rows = await sql(`delete from games where owner = $1 and id = $2 returning id`, [owner, id]);
  if (rows.length === 0) return json({ error: "That game is not on your shelf." }, 404);
  return new Response(null, { status: 204, headers: { "cache-control": "private, no-store" } });
}
