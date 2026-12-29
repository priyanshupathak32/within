-- Whether what is left of a limit is added to the next month. It sits beside
-- the amount, so it has a start month too and turning it off later never
-- changes how an earlier month is judged.
alter table category_limits add column carry boolean not null default false;

-- Money handed over to even out a month of a shared budget.
create table settlements (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references budgets on delete cascade,
  month       date not null check (extract(day from month) = 1),
  from_person uuid references users on delete set null,
  to_person   uuid references users on delete set null,
  amount      bigint not null check (amount between 1 and 100000000000000),
  created_at  timestamptz not null default now(),
  check (from_person <> to_person)
);
create index settlements_month on settlements (user_id, month);
create index settlements_from on settlements (from_person);
create index settlements_to on settlements (to_person);

grant select, insert, update, delete on settlements to within_app;
alter table settlements enable row level security;
create policy own_rows on settlements to within_app
  using (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
