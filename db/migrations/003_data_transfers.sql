-- Day 5: a short record of exports, restores and nightly backups, so Facilitator Mode can show
-- when the data was last saved somewhere else. No personal data; not part of the export itself.
create table data_transfers (
  id bigserial primary key,
  kind text not null check (kind in ('download', 'restore', 'nightly')),
  at timestamptz not null default now(),
  rows integer not null check (rows >= 0),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$')
);
create index data_transfers_kind_at on data_transfers (kind, at desc);
