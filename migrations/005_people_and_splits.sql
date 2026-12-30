-- People outside the app: who owes whom, as in a khata. Like everything else
-- it belongs to a budget, so a couple or a shop can keep one together.
create table contacts (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references budgets on delete cascade,
  name       text not null check (length(name) between 1 and 60),
  phone      text check (phone ~ '^\+?[0-9]{7,15}$'),
  due_on     date,
  created_at timestamptz not null default now(),
  unique (user_id, id)
);
create index contacts_user on contacts (user_id);

alter table transactions add constraint transactions_in_budget unique (user_id, id);

-- Above zero: they owe you more (you gave). Below zero: you got.
create table contact_entries (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null,
  contact_id     uuid not null,
  amount         bigint not null check (amount <> 0 and abs(amount) <= 100000000000000),
  on_date        date not null check (on_date between '2000-01-01' and '2100-12-31'),
  note           text not null default '' check (length(note) <= 200),
  -- Set when it is someone's share of an expense: deleting the expense takes it along.
  transaction_id uuid,
  created_at     timestamptz not null default now(),
  foreign key (user_id, contact_id) references contacts (user_id, id) on delete cascade,
  foreign key (user_id, transaction_id) references transactions (user_id, id) on delete cascade
);
create index contact_entries_list on contact_entries (user_id, contact_id, on_date desc, created_at desc);
create index contact_entries_transaction on contact_entries (user_id, transaction_id) where transaction_id is not null;

-- In a shared budget, who an expense was for: {"person": amount}, adding up to
-- the whole. Null is the usual case, everyone equally.
alter table transactions add column split jsonb check (jsonb_typeof(split) = 'object');

alter table users add column upi text check (length(upi) <= 100);

do $$
declare t text;
begin
  foreach t in array array['contacts', 'contact_entries'] loop
    execute format('grant select, insert, update, delete on %I to within_app', t);
    execute format('alter table %I enable row level security', t);
    execute format('create policy own_rows on %I to within_app using (user_id = nullif(current_setting(''app.user_id'', true), '''')::uuid)', t);
  end loop;
end $$;
