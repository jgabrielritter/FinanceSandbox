-- Finance Sandbox server schema, version 1.
--
-- The simulation itself lives in one JSON document per learner
-- (learner_documents.state), produced and checked by the same engine the app
-- runs (src/services). Postgres holds accounts, sign-in, sessions, that
-- document, and a log of every command a device sent, which is what makes
-- offline replays and retries safe. See docs/technical/BACKEND-DECISION.md.
--
-- All simulated money is integer cents inside the document. Nothing here is
-- a real account, balance or payment.

create table users (
  id               uuid primary key default gen_random_uuid(),
  created_at       timestamptz not null default now(),
  last_sign_in_at  timestamptz
);

-- How a person signs in. Only email codes today; Sign in with Apple (or any
-- other provider) is a new row type here, not a change to users.
create table identities (
  provider    text not null check (provider in ('email')),
  -- For 'email': the address, trimmed and lower-cased.
  subject     text not null check (char_length(subject) between 3 and 254),
  user_id     uuid not null references users (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (provider, subject)
);
create index identities_user_idx on identities (user_id);

-- One-time sign-in codes. Only an HMAC of the code is stored, so a database
-- read does not reveal a usable code. Rows are deleted a day after they expire.
create table sign_in_codes (
  id           uuid primary key default gen_random_uuid(),
  email        text not null check (char_length(email) between 3 and 254),
  code_hash    bytea not null,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  attempts     integer not null default 0 check (attempts >= 0),
  consumed_at  timestamptz,
  check (expires_at > created_at)
);
create index sign_in_codes_email_idx on sign_in_codes (email, created_at desc);

-- Device sessions. The bearer token is 32 random bytes held in the device's
-- keychain; only its SHA-256 is stored here.
create table sessions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references users (id) on delete cascade,
  token_hash    bytea not null unique,
  device_name   text check (device_name is null or char_length(device_name) <= 100),
  platform      text check (platform is null or platform in ('ios', 'ipados', 'macos', 'windows', 'web-dev')),
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz not null default now(),
  expires_at    timestamptz not null,
  revoked_at    timestamptz
);
create index sessions_user_idx on sessions (user_id);

-- The learner's simulation: profile, settings, ledger, budgets, learning
-- progress. `version` goes up by one for every command that changes it, so a
-- device can tell whether its copy is current.
create table learner_documents (
  user_id               uuid primary key references users (id) on delete cascade,
  schema_version        integer not null check (schema_version > 0),
  version               bigint not null check (version > 0),
  state                 jsonb not null,
  -- 'server': every change was made by commands this server ran.
  -- 'imported': the learner uploaded progress made without an account; the
  -- attempts listed in imported_attempt_ids were not witnessed by the server.
  origin                text not null default 'server' check (origin in ('server', 'imported')),
  imported_at           timestamptz,
  imported_attempt_ids  text[] not null default '{}',
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  check ((origin = 'imported') = (imported_at is not null))
);

-- One kept copy of earlier data (before an upgrade, or data that could not be
-- read), exactly as it was stored. Mirrors the app's on-device backup slot.
create table document_backups (
  user_id       uuid primary key references users (id) on delete cascade,
  reason        text not null check (reason in ('upgraded', 'unreadable', 'newer-version', 'upgrade-failed')),
  from_version  integer,
  content       text not null,
  saved_at      timestamptz not null
);

-- Every command a device sent, with the result it got. A retry with the same
-- id gets the same result without running again; the same id with different
-- arguments is refused. Financial commands also use the id as the ledger's
-- idempotency key, so the ledger refuses a double posting on its own.
create table commands (
  user_id             uuid not null references users (id) on delete cascade,
  command_id          uuid not null,
  session_id          uuid references sessions (id) on delete set null,
  name                text not null check (char_length(name) between 1 and 60),
  args                jsonb not null,
  -- When the device recorded it (possibly offline). Informational: the
  -- simulation uses the server's clock.
  client_recorded_at  timestamptz,
  received_at         timestamptz not null default now(),
  ok                  boolean not null,
  result              jsonb not null,
  version_after       bigint not null check (version_after > 0),
  primary key (user_id, command_id)
);
create index commands_user_received_idx on commands (user_id, received_at);
