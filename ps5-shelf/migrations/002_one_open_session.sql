create unique index if not exists sessions_one_open_per_owner
  on sessions (owner)
  where ended_at is null;
