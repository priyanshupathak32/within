-- Phones and browsers that asked for reminders. Tied to a sign-in, so signing
-- out, changing the password or letting a sign-in lapse also stops them.
create table push_devices (
  endpoint   text primary key check (length(endpoint) <= 1000),
  person_id  uuid not null references users on delete cascade,
  session    bytea not null references sessions (token_hash) on delete cascade,
  p256dh     text not null,
  auth       text not null,
  time_zone  text not null,
  created_at timestamptz not null default now()
);
create index push_devices_person on push_devices (person_id);
create index push_devices_session on push_devices (session);

-- What a person has already been reminded of, so nothing is said twice.
create table reminders_sent (
  person_id uuid not null references users on delete cascade,
  item      text not null,
  sent_at   timestamptz not null default now(),
  primary key (person_id, item)
);

alter table users
  add column remind_days smallint not null default 1 check (remind_days between 0 and 7),
  add column reminders_checked_at timestamptz not null default '2000-01-01';

-- The key pair that push services know this app by. Made on first use.
create table app_keys (name text primary key, value jsonb not null);
