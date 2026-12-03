-- GuardPay schema (prototype, simulated data only)
-- Money is integer satang (bigint). All writes go through security definer functions.

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  demo_key text unique not null,                  -- u15 | u17 | u19 | reviewer
  display_name text not null,
  role text not null check (role in ('user','reviewer')),
  age_band text check (age_band in ('15-17','18+'))
);

create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid null references public.profiles(id) on delete cascade,
  name text not null,
  masked_no text not null,                        -- e.g. xxx-x-x1234-x (display only)
  available bigint not null default 0 check (available >= 0),
  held bigint not null default 0 check (held >= 0),
  initial_available bigint not null default 0,    -- used by demo_reset
  is_simulated_recipient boolean not null default false
);
create index on public.accounts(owner_id);

create table public.recipient_profiles (
  account_id uuid primary key references public.accounts(id) on delete cascade,
  account_age_days int not null,
  youth_senders_24h int not null default 0,
  unique_senders_24h int not null default 0,
  round_night_ratio numeric not null default 0,
  median_minutes_to_move_out int not null default 1440,
  on_official_list boolean not null default false
);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  sender_account_id uuid not null references public.accounts(id),
  recipient_account_id uuid not null references public.accounts(id),
  amount bigint not null check (amount > 0),
  idempotency_key text not null,
  status text not null check (status in ('completed','awaiting_confirm','held','awaiting_reconfirm',
                                          'awaiting_review','cancelled','expired','blocked')),
  level text not null check (level in ('low','medium','high','blocked')),
  age_band text not null check (age_band in ('15-17','18+')),
  score int not null default 0,
  reason_codes text[] not null default '{}',
  score_latency_ms int,
  warning_variant text null check (warning_variant in ('guardpay','generic')),
  created_at timestamptz not null default now(),
  demo_created_at timestamptz not null,
  hold_until timestamptz null,
  decision_deadline timestamptz null,
  updated_at timestamptz not null default now(),
  unique (sender_account_id, idempotency_key)
);
create index on public.transactions(status);
create index on public.transactions(recipient_account_id, demo_created_at);

create table public.experiment_events (
  id bigserial primary key,
  tx_id uuid not null references public.transactions(id) on delete cascade,
  variant text not null check (variant in ('guardpay','generic')),
  choice text not null check (choice in ('continue','cancel','delay')),
  at timestamptz not null default now()
);

create table public.eval_labels (
  account_id uuid primary key references public.accounts(id) on delete cascade,
  is_risky boolean not null
);

create table public.eval_runs (
  id bigserial primary key,
  at timestamptz not null default now(),
  n int not null,
  precision numeric not null,
  recall numeric not null,
  false_positive_rate numeric not null,
  detail jsonb not null default '{}'
);

create table public.audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  actor uuid null,
  tx_id uuid null,
  event text not null,
  detail jsonb not null default '{}'
);

create table public.demo_clock (
  id int primary key default 1 check (id = 1),
  offset_seconds bigint not null default 0
);
insert into public.demo_clock(id, offset_seconds) values (1, 0);

-- ---------- Row Level Security ----------
alter table public.profiles enable row level security;
alter table public.accounts enable row level security;
alter table public.recipient_profiles enable row level security;
alter table public.transactions enable row level security;
alter table public.experiment_events enable row level security;
alter table public.eval_labels enable row level security;
alter table public.eval_runs enable row level security;
alter table public.audit_log enable row level security;
alter table public.demo_clock enable row level security;

-- Start from zero privileges for client roles, then grant only reads.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

grant select on public.profiles, public.accounts, public.transactions, public.eval_runs, public.demo_clock
  to authenticated;

-- profiles: own row only
create policy profiles_self on public.profiles for select to authenticated
  using (id = auth.uid());

-- accounts: own accounts only. Recipients are listed via list_recipients() (name + masked number).
create policy accounts_own on public.accounts for select to authenticated
  using (owner_id = auth.uid());

-- transactions: only those sent from the user's own accounts.
-- Reviewers get NO direct table access; they use reviewer_queue() which masks fields.
create policy tx_own on public.transactions for select to authenticated
  using (exists (select 1 from public.accounts a
                 where a.id = sender_account_id and a.owner_id = auth.uid()));

create policy eval_runs_read on public.eval_runs for select to authenticated using (true);
create policy demo_clock_read on public.demo_clock for select to authenticated using (true);

-- recipient_profiles, eval_labels, experiment_events, audit_log: no client policies => no access.

-- audit_log append-only for every role (service_role and functions included)
revoke update, delete, truncate on public.audit_log from public, anon, authenticated, service_role;

