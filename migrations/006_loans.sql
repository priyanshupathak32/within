-- A loan is worked out from its terms, so nothing has to be updated each month.
-- The last EMI of a loan is usually smaller than the rest.
alter table repeats add column last_amount bigint check (last_amount between 1 and 100000000000000);

create table loans (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references budgets on delete cascade,
  name       text not null check (length(name) between 1 and 40),
  -- Records each EMI as an expense, when asked to.
  repeat_id  uuid,
  created_at timestamptz not null default now(),
  unique (user_id, id),
  foreign key (user_id, repeat_id) references repeats (user_id, id) on delete set null (repeat_id)
);
create index loans_user on loans (user_id);

-- What was owed on a date, and how it is paid from then on. A new rate or EMI
-- adds a row, so earlier months keep the balance they had.
create table loan_terms (
  id      uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  loan_id uuid not null,
  as_of   date not null check (as_of between '2000-01-01' and '2100-12-31'),
  balance bigint not null check (balance between 0 and 100000000000000),
  rate    integer not null check (rate between 0 and 10000), -- Hundredths of a percent a year.
  emi     bigint not null check (emi between 1 and 100000000000000),
  next_on date not null check (next_on > as_of and next_on <= '2100-12-31'),
  unique (user_id, id),
  unique (loan_id, as_of),
  foreign key (user_id, loan_id) references loans (user_id, id) on delete cascade
);

create table loan_extras (
  id       uuid primary key default gen_random_uuid(),
  user_id  uuid not null,
  terms_id uuid not null,
  on_date  date not null,
  amount   bigint not null check (amount between 1 and 100000000000000),
  created_at timestamptz not null default now(),
  foreign key (user_id, terms_id) references loan_terms (user_id, id) on delete cascade
);
create index loan_extras_terms on loan_extras (user_id, terms_id);

do $$
declare t text;
begin
  foreach t in array array['loans', 'loan_terms', 'loan_extras'] loop
    execute format('grant select, insert, update, delete on %I to within_app', t);
    execute format('alter table %I enable row level security', t);
    execute format('create policy own_rows on %I to within_app using (user_id = nullif(current_setting(''app.user_id'', true), '''')::uuid)', t);
  end loop;
end $$;
