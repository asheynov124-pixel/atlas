create table if not exists missions (
  id text primary key,
  title text not null,
  goal text not null,
  workflow_id text not null,
  template_id text,
  director_id text not null,
  skill_ids jsonb not null default '[]'::jsonb,
  agent_ids jsonb not null default '[]'::jsonb,
  status text not null,
  mode text not null,
  plan jsonb,
  synthesis text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists mission_events (
  id bigserial primary key,
  mission_id text not null references missions(id),
  at timestamptz not null default now(),
  kind text not null,
  agent_id text,
  payload jsonb not null default '{}'::jsonb
);

create index if not exists mission_events_mission_id_idx on mission_events (mission_id, id);

create table if not exists agent_runs (
  id text primary key,
  mission_id text not null references missions(id),
  agent_id text not null,
  task text not null,
  status text not null,
  mode text not null,
  output text not null default '',
  started_at timestamptz,
  finished_at timestamptz
);

create index if not exists agent_runs_mission_id_idx on agent_runs (mission_id);
