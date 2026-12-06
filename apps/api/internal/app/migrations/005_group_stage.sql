-- This migration was never published before this version: no deployed database has applied an earlier form of it.
-- A local database created from an earlier build of this branch must be recreated (drop it and start the API again).
-- Scripted sessions on a group's page: an ordered list of short notes shown one at a time.
create table if not exists stage_shows(
  group_id bigint not null references groups(id) on delete cascade,
  host bigint not null references users(id) on delete cascade,
  state text not null default 'draft' check (state in ('draft','live','revealed')),
  shown integer not null default 0 check (shown >= 0),
  reveal_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key(group_id,host)
);
create table if not exists stage_clues(
  id bigserial primary key,
  group_id bigint not null,
  host bigint not null,
  position integer not null check (position >= 0),
  art text not null default '' check (char_length(art) <= 24),
  body text not null check (char_length(body) between 1 and 160),
  foreign key(group_id,host) references stage_shows(group_id,host) on delete cascade,
  unique(group_id,host,position) deferrable initially deferred
);
create table if not exists stage_guesses(
  group_id bigint not null,
  host bigint not null,
  guesser bigint not null references users(id) on delete cascade,
  guess bigint not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(group_id,host,guesser),
  foreign key(group_id,host) references stage_shows(group_id,host) on delete cascade
);
