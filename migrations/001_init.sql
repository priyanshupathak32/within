-- Accounts ---------------------------------------------------------------

create table users (
  id                uuid primary key default gen_random_uuid(),
  email             text not null check (length(email) <= 254),
  name              text not null default '' check (length(name) <= 80),
  password_hash     text not null,
  currency          char(3) not null default 'INR',
  email_verified_at timestamptz,
  created_at        timestamptz not null default now()
);
create unique index users_email_key on users (lower(email));

-- Only SHA-256 hashes of tokens are stored: a leaked table cannot be replayed.
create table sessions (
  token_hash   bytea primary key,
  user_id      uuid not null references users on delete cascade,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  expires_at   timestamptz not null
);
create index sessions_user on sessions (user_id);
create index sessions_expiry on sessions (expires_at);

create table email_tokens (
  token_hash bytea primary key,
  user_id    uuid not null references users on delete cascade,
  purpose    text not null check (purpose in ('verify', 'reset')),
  expires_at timestamptz not null,
  used_at    timestamptz
);
create index email_tokens_user on email_tokens (user_id);

create table rate_limits (
  key        text not null,
  bucket     timestamptz not null,
  hits       integer not null default 1,
  primary key (key, bucket)
);

-- Tenant data ------------------------------------------------------------
-- Money is a whole number of minor units (paise, cents). Never a float.

create table categories (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users on delete cascade,
  name        text not null check (length(name) between 1 and 40),
  archived_at timestamptz,
  created_at  timestamptz not null default now(),
  unique (user_id, id)
);
create unique index categories_name on categories (user_id, lower(name)) where archived_at is null;

-- A limit applies from its month until the next row, so changing a limit
-- today never rewrites how a past month is judged.
create table category_limits (
  user_id        uuid not null,
  category_id    uuid not null,
  effective_from date not null check (extract(day from effective_from) = 1),
  amount         bigint not null check (amount between 0 and 100000000000000),
  primary key (category_id, effective_from),
  foreign key (user_id, category_id) references categories (user_id, id) on delete cascade
);
create index category_limits_user on category_limits (user_id);

create table transactions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users on delete cascade,
  category_id uuid not null,
  amount      bigint not null check (amount between 1 and 100000000000000),
  spent_on    date not null check (spent_on between '2000-01-01' and '2100-12-31'),
  note        text not null default '' check (length(note) <= 200),
  created_at  timestamptz(3) not null default now(),
  -- The composite key makes it impossible to file a transaction under
  -- another user's category.
  foreign key (user_id, category_id) references categories (user_id, id)
);
create index transactions_list on transactions (user_id, spent_on desc, created_at desc, id desc);
create index transactions_category on transactions (user_id, category_id);

-- Isolation ----------------------------------------------------------------
-- Every tenant query runs as within_app, which can touch only these three
-- tables and only rows whose user_id is the signed-in user. A query that
-- forgets its WHERE clause still cannot see anyone else's data.

do $$
begin
  if not exists (select from pg_roles where rolname = 'within_app') then
    create role within_app nologin;
  end if;
end $$;
grant within_app to current_user;
do $$ begin execute format('grant usage on schema %I to within_app', current_schema()); end $$;
grant select, insert, update, delete on categories, category_limits, transactions to within_app;

alter table categories enable row level security;
alter table category_limits enable row level security;
alter table transactions enable row level security;

create policy own_rows on categories to within_app
  using (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
create policy own_rows on category_limits to within_app
  using (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
create policy own_rows on transactions to within_app
  using (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
