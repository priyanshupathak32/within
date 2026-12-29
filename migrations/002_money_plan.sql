-- Income is a transaction with no category, so one list, search, edit and
-- export serve both, and sums per category never include it.
alter table transactions alter column category_id drop not null;

-- Bills, subscriptions and pay that come round again. Occurrence n falls on
-- starts_on plus n periods; `done` counts those already recorded.
create table repeats (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users on delete cascade,
  category_id uuid,
  amount      bigint not null check (amount between 1 and 100000000000000),
  note        text not null default '' check (length(note) <= 200),
  every       text not null check (every in ('week', 'month', 'year')),
  starts_on   date not null check (starts_on between '2000-01-01' and '2100-12-31'),
  times       integer check (times between 1 and 1000),
  done        integer not null default 0,
  next_on     date, -- Null once every payment has been recorded.
  created_at  timestamptz not null default now(),
  unique (user_id, id),
  foreign key (user_id, category_id) references categories (user_id, id) on delete cascade
);
create index repeats_due on repeats (user_id, next_on);
create index repeats_category on repeats (user_id, category_id);

alter table transactions add column repeat_id uuid;
alter table transactions add foreign key (user_id, repeat_id)
  references repeats (user_id, id) on delete set null (repeat_id);
create index transactions_repeat on transactions (user_id, repeat_id) where repeat_id is not null;

create table goals (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users on delete cascade,
  name       text not null check (length(name) between 1 and 40),
  target     bigint not null check (target between 1 and 100000000000000),
  due_on     date,
  created_at timestamptz not null default now(),
  unique (user_id, id)
);
create index goals_user on goals (user_id);

create table goal_entries (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null,
  goal_id    uuid not null,
  amount     bigint not null check (amount <> 0 and abs(amount) <= 100000000000000),
  created_at timestamptz not null default now(),
  foreign key (user_id, goal_id) references goals (user_id, id) on delete cascade
);
create index goal_entries_goal on goal_entries (user_id, goal_id);

-- What someone has and owes. A balance holds from its date until the next one.
create table accounts (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users on delete cascade,
  name       text not null check (length(name) between 1 and 40),
  kind       text not null check (kind in ('own', 'owe')),
  created_at timestamptz not null default now(),
  unique (user_id, id)
);
create index accounts_user on accounts (user_id);

create table balances (
  user_id    uuid not null,
  account_id uuid not null,
  on_date    date not null check (on_date between '2000-01-01' and '2100-12-31'),
  amount     bigint not null check (amount between 0 and 100000000000000),
  primary key (account_id, on_date),
  foreign key (user_id, account_id) references accounts (user_id, id) on delete cascade
);
create index balances_user on balances (user_id);

do $$
declare t text;
begin
  foreach t in array array['repeats', 'goals', 'goal_entries', 'accounts', 'balances'] loop
    execute format('grant select, insert, update, delete on %I to within_app', t);
    execute format('alter table %I enable row level security', t);
    execute format('create policy own_rows on %I to within_app using (user_id = nullif(current_setting(''app.user_id'', true), '''')::uuid)', t);
  end loop;
end $$;
