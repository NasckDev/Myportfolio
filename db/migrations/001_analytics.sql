create schema if not exists analytics;

create table analytics.tags (
  slug text primary key check (slug ~ '^[a-z0-9-]{1,40}$'),
  label text not null check (char_length(label) between 1 and 80),
  note text check (char_length(note) <= 280),
  created_at timestamptz not null default now()
);

create table analytics.visitors (
  id uuid primary key,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  tag text check (tag ~ '^[a-z0-9-]{1,40}$')
);

create table analytics.sessions (
  id uuid primary key,
  visitor_id uuid not null references analytics.visitors (id) on delete cascade,
  site text not null,
  started_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  engaged_seconds integer not null default 0,
  country text,
  region text,
  city text,
  referrer_host text,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  tag text,
  device text,
  os text,
  browser text,
  entry_path text
);

create index sessions_site_started on analytics.sessions (site, started_at desc);
create index sessions_started on analytics.sessions (started_at desc);
create index sessions_visitor on analytics.sessions (visitor_id);
create index sessions_tag on analytics.sessions (tag) where tag is not null;

create table analytics.pageviews (
  id uuid primary key,
  session_id uuid not null references analytics.sessions (id) on delete cascade,
  path text not null,
  at timestamptz not null default now(),
  engaged_seconds integer not null default 0
);

create index pageviews_session on analytics.pageviews (session_id, at);

create table analytics.events (
  id bigint generated always as identity primary key,
  session_id uuid not null references analytics.sessions (id) on delete cascade,
  name text not null,
  props jsonb not null default '{}'::jsonb,
  at timestamptz not null default now()
);

create index events_name_at on analytics.events (name, at desc);
create index events_session on analytics.events (session_id);
