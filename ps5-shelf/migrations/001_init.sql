create table if not exists games (
  id text primary key,
  owner text not null,
  title text not null,
  platform text not null default 'ps5',
  status text not null default 'backlog',
  progress_pct integer not null default 0,
  hours_played numeric not null default 0,
  trophies_earned integer,
  trophies_total integer,
  platinum boolean not null default false,
  notes text not null default '',
  last_played_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists games_owner_idx on games (owner, updated_at desc);

create table if not exists sessions (
  id text primary key,
  owner text not null,
  game_id text not null references games (id) on delete cascade,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  minutes integer,
  remote boolean not null default false,
  device text not null default '',
  notes text not null default ''
);

create index if not exists sessions_owner_idx on sessions (owner, started_at desc);
create index if not exists sessions_game_idx on sessions (game_id, started_at desc);

create table if not exists consoles (
  owner text primary key,
  nickname text not null default 'PS5',
  online_id text not null default '',
  rest_mode_ready boolean not null default false,
  remote_play_enabled boolean not null default false,
  notes text not null default '',
  updated_at timestamptz not null default now()
);
