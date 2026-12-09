-- Kept: initial schema (BUILD.md §6).
-- Every table has id, user_id, created_at, and Row Level Security: a signed-in user sees only rows with user_id = auth.uid().
-- Server code (webhooks, crons) uses the service role, which bypasses RLS, and always filters by the owner's user_id itself.

create extension if not exists pgcrypto;

-- ---------- settings (one row per user; the owner row also marks who the owner is) ----------
create table app_settings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  kill_switch boolean not null default false,
  test_mode boolean not null default false,
  dormant_enabled boolean not null default true,            -- "Follow every search quietly"
  provider_state text not null default 'ok'
    check (provider_state in ('ok','exa_out_of_credit','anthropic_limit_hit')),
  first_signin_at timestamptz,                               -- starts the 14-day lean period (§8.4)
  first_standalone_signin_at timestamptz,                    -- first sign-in from the installed home-screen app (§16 item 3)
  budget_override_usd numeric,                               -- test hook: e.g. 0.01 to exercise pacing (§11)
  pacing_step int not null default 0,                        -- 0 = normal; 1..5 = degradation step in force today
  pacing_computed_at timestamptz,
  paused_monitors jsonb not null default '[]'::jsonb,        -- kill switch bookkeeping
  owner_email text
);

-- ---------- modes ----------
create table modes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  name text not null,
  instructions text not null default '',
  preferred_domains text[] not null default '{}',
  blocked_domains text[] not null default '{}',
  sources text not null default 'web' check (sources in ('web','web+courtlistener')),
  is_default boolean not null default false
);
create index modes_user on modes(user_id);

-- ---------- threads ----------
create table threads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  question text not null,
  mode_id uuid references modes(id) on delete set null,
  status text not null default 'dormant' check (status in ('dormant','active','muted','expired')),
  cadence text check (cadence in ('daily','weekly')),
  position text,                                             -- Litigator only: a generic legal proposition (§10.1)
  asked_at timestamptz not null default now(),
  baseline_date timestamptz not null default now(),
  next_check_at timestamptz,
  last_checked_at timestamptz,
  exa_monitor_id text,
  exa_monitor_secret text,                                   -- AES-256-GCM ciphertext, never plain
  cl_alert_id text,
  answer_md text,
  answer_sources jsonb not null default '[]'::jsonb,
  disagreement_md text,
  origin text not null default 'search' check (origin in ('search','replay')),
  compare_result text check (compare_result in ('kept_only','perplexity_only','both','neither')),
  compare_note text,
  queries jsonb not null default '{}'::jsonb,                -- {web:[...], courtlistener: '...'|null} from P1, reused by re-checks
  deep boolean not null default false,
  updated_at timestamptz not null default now()
);
create index threads_user_status on threads(user_id, status);
create index threads_due on threads(status, next_check_at);
create index threads_monitor on threads(exa_monitor_id);
create index threads_alert on threads(cl_alert_id);

-- ---------- seen items ----------
create table seen_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  thread_id uuid not null references threads(id) on delete cascade,
  normalized_url text not null,
  title text,
  published_at timestamptz,
  source text,
  unique (thread_id, normalized_url)
);

-- ---------- deliveries (everything that might be a change: webhooks, batch checks, refreshes, replays, tests) ----------
create table deliveries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  thread_id uuid references threads(id) on delete set null,
  source text not null check (source in ('exa','cl','batch','refresh','replay','test')),
  raw_payload jsonb not null default '{}'::jsonb,
  idempotency_key text not null unique,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  verdict text check (verdict in ('MATERIAL','MINOR','DUPLICATE','ERROR','DEFERRED')),
  confidence numeric,
  reason text,
  external_ref text,                                         -- Exa monitor id / CourtListener alert id
  signature_ok boolean,
  ack_ms int,                                                -- how long the webhook took to answer
  attempts int not null default 0
);
create index deliveries_unprocessed on deliveries(processed_at) where processed_at is null;
create index deliveries_thread on deliveries(thread_id);
create index deliveries_source_time on deliveries(source, received_at desc);

-- ---------- updates (what the feed shows) ----------
create table updates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  thread_id uuid not null references threads(id) on delete cascade,
  delivery_id uuid references deliveries(id) on delete set null,
  body_md text not null,
  sources jsonb not null default '[]'::jsonb,
  legal_label text check (legal_label in ('possible_adverse','supports','neutral')),
  resurfaced_dormant boolean not null default false,
  origin_excluded_from_gates boolean not null default false, -- true for replay and test cards
  origin text not null default 'live' check (origin in ('live','replay','test')),
  is_minor boolean not null default false,                   -- MINOR items: on the Thread, never in the feed
  seen_at timestamptz,
  rating text check (rating in ('useful','not_useful')),
  rated_at timestamptz
);
create index updates_feed on updates(user_id, is_minor, created_at desc);
create index updates_thread on updates(thread_id, created_at desc);

-- ---------- recall log ----------
create table missed_changes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  description text not null,
  source_where_learned text not null
    check (source_where_learned in ('westlaw','lexis','nj_courts','perplexity','news','other')),
  thread_id uuid references threads(id) on delete set null,
  date date not null default current_date
);

-- ---------- usage and cost ----------
create table usage_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  kind text not null check (kind in ('claude','exa_search','exa_contents','exa_monitor_run_est','courtlistener')),
  model text,
  input_tokens int,
  output_tokens int,
  units numeric,
  est_cost_usd numeric not null default 0,
  thread_id uuid references threads(id) on delete set null,
  purpose text,
  at timestamptz not null default now()
);
create index usage_at on usage_events(user_id, at desc);

-- ---------- errors, health, feedback ----------
create table errors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  route text not null,
  message text not null,
  context jsonb not null default '{}'::jsonb,
  at timestamptz not null default now()
);
create index errors_at on errors(at desc);

create table health (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  "check" text not null,
  status text not null check (status in ('ok','warn','fail','info')),
  detail jsonb not null default '{}'::jsonb,
  at timestamptz not null default now()
);
create index health_check_at on health("check", at desc);

create table feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  text text not null,
  screen text,
  at timestamptz not null default now()
);

-- ---------- Replay queue (resumable, batches of 5) ----------
create table replay_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  batch_id uuid not null,
  position int not null,
  question text not null,
  baseline_date timestamptz not null,
  mode_id uuid references modes(id) on delete set null,
  status text not null default 'pending' check (status in ('pending','running','done','error','deferred')),
  thread_id uuid references threads(id) on delete set null,
  changes_found int not null default 0,
  error text,
  updated_at timestamptz not null default now()
);
create index replay_pending on replay_items(user_id, status, position);

-- ---------- alert email de-duplication ----------
create table alerts_sent (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  dedupe_key text not null unique,
  kind text not null,
  sent_at timestamptz not null default now()
);

-- ---------- vendor objects created by the live capability check (never tied to a Thread) ----------
create table live_check_objects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  kind text not null check (kind in ('exa_monitor','cl_alert')),
  external_id text not null,
  secret_enc text,
  deleted_at timestamptz,
  notes jsonb not null default '{}'::jsonb
);

-- ---------- Row Level Security on every table ----------
do $$
declare t text;
begin
  foreach t in array array['app_settings','modes','threads','seen_items','deliveries','updates','missed_changes',
                           'usage_events','errors','health','feedback','replay_items','alerts_sent','live_check_objects']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy %I on %I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t || '_own_rows', t);
  end loop;
end $$;

-- keep threads.updated_at current
create or replace function touch_updated_at() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end $$;
create trigger threads_touch before update on threads for each row execute function touch_updated_at();
create trigger replay_touch before update on replay_items for each row execute function touch_updated_at();
