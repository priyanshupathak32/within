-- A budget is the space that limits, transactions, goals and accounts live in.
-- Everyone has a personal one, whose id is their own user id. So the user_id
-- column on those tables now means "the budget this belongs to", every
-- existing row is already in the right place, and row security is unchanged.
create table budgets (
  id          uuid primary key default gen_random_uuid(),
  personal_of uuid unique references users on delete cascade,
  name        text not null check (length(name) between 1 and 40),
  currency    char(3), -- Null: the currency of the person it belongs to.
  created_at  timestamptz not null default now(),
  check (personal_of is null or personal_of = id),
  check ((personal_of is null) = (currency is not null))
);

create table members (
  budget_id uuid not null references budgets on delete cascade,
  person_id uuid not null references users on delete cascade,
  role      text not null check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (budget_id, person_id)
);
create index members_person on members (person_id);
create unique index members_one_owner on members (budget_id) where role = 'owner';

create table invites (
  id         uuid primary key default gen_random_uuid(),
  token_hash bytea not null unique,
  budget_id  uuid not null references budgets on delete cascade,
  invited_by uuid not null references users on delete cascade,
  email      text check (length(email) <= 254),
  expires_at timestamptz not null
);
create index invites_budget on invites (budget_id);

-- A trigger, so that no way of creating a user can miss it.
create function add_personal_budget() returns trigger language plpgsql as $$
begin
  insert into budgets (id, personal_of, name) values (new.id, new.id, 'Personal');
  insert into members (budget_id, person_id, role) values (new.id, new.id, 'owner');
  return new;
end $$;
create trigger users_personal_budget after insert on users for each row execute function add_personal_budget();

insert into budgets (id, personal_of, name, created_at) select id, id, 'Personal', created_at from users;
insert into members (budget_id, person_id, role, joined_at) select id, id, 'owner', created_at from users;

alter table categories   drop constraint categories_user_id_fkey,   add constraint categories_user_id_fkey   foreign key (user_id) references budgets on delete cascade;
alter table transactions drop constraint transactions_user_id_fkey, add constraint transactions_user_id_fkey foreign key (user_id) references budgets on delete cascade;
alter table repeats      drop constraint repeats_user_id_fkey,      add constraint repeats_user_id_fkey      foreign key (user_id) references budgets on delete cascade;
alter table goals        drop constraint goals_user_id_fkey,        add constraint goals_user_id_fkey        foreign key (user_id) references budgets on delete cascade;
alter table accounts     drop constraint accounts_user_id_fkey,     add constraint accounts_user_id_fkey     foreign key (user_id) references budgets on delete cascade;

-- Who paid, for budgets with more than one person. Kept when they leave.
alter table transactions add column paid_by uuid references users on delete set null;
alter table repeats      add column paid_by uuid references users on delete set null;
create index transactions_paid_by on transactions (paid_by);
create index repeats_paid_by on repeats (paid_by);
