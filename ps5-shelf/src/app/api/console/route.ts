import { sql } from "@/lib/db";
import { json, readBody, requireOwner } from "@/lib/owner";
import { parseConsoleInput } from "@/lib/remote";
import { mapConsole } from "@/lib/rows";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const owner = await requireOwner(request);
  if (owner instanceof Response) return owner;
  const rows = await sql(
    `select nickname, online_id, rest_mode_ready, remote_play_enabled, notes
     from consoles where owner = $1`,
    [owner],
  );
  return json({ console: mapConsole(rows[0] as never) });
}

export async function PUT(request: Request) {
  const owner = await requireOwner(request);
  if (owner instanceof Response) return owner;
  const body = await readBody(request);
  if (body instanceof Response) return body;
  const parsed = parseConsoleInput(body);
  if (typeof parsed === "string") return json({ error: parsed }, 400);
  const rows = await sql(
    `insert into consoles (owner, nickname, online_id, rest_mode_ready, remote_play_enabled, notes, updated_at)
     values ($1,$2,$3,$4,$5,$6, now())
     on conflict (owner) do update set
       nickname = excluded.nickname,
       online_id = excluded.online_id,
       rest_mode_ready = excluded.rest_mode_ready,
       remote_play_enabled = excluded.remote_play_enabled,
       notes = excluded.notes,
       updated_at = now()
     returning nickname, online_id, rest_mode_ready, remote_play_enabled, notes`,
    [
      owner,
      parsed.nickname,
      parsed.onlineId,
      parsed.restModeReady,
      parsed.remotePlayEnabled,
      parsed.notes,
    ],
  );
  return json({ console: mapConsole(rows[0] as never) });
}
