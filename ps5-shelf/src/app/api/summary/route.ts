import { sql } from "@/lib/db";
import { json, requireOwner } from "@/lib/owner";
import { libraryStats } from "@/lib/progress";
import { mapGame } from "@/lib/rows";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const owner = await requireOwner(request);
  if (owner instanceof Response) return owner;
  const rows = await sql(
    `select id, title, platform, status, progress_pct, hours_played, trophies_earned, trophies_total,
            platinum, notes, last_played_at, created_at, updated_at
     from games where owner = $1`,
    [owner],
  );
  const games = rows.map((row) => mapGame(row as never));
  const open = await sql<{ count: string | number }>(
    `select count(*)::int as count from sessions where owner = $1 and ended_at is null`,
    [owner],
  );
  return json({
    stats: libraryStats(games),
    openSessions: Number(open[0]?.count ?? 0),
  });
}
