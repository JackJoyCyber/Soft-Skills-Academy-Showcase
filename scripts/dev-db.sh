#!/usr/bin/env bash
# Starts the throwaway Postgres 16 that Claude Code cloud sessions come with, on
# 127.0.0.1:54329, and creates ssa_dev and ssa_test. Safe to run repeatedly.
#   bash scripts/dev-db.sh
set -euo pipefail

PORT=54329
DATA=/tmp/ssa-pg/data
BIN=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)
if [ -z "${BIN}" ]; then
  echo "PostgreSQL server binaries not found under /usr/lib/postgresql" >&2
  exit 1
fi

as_pg() { if [ "$(id -u)" = 0 ]; then su postgres -c "$1"; else bash -c "$1"; fi; }

if pg_isready -q -h 127.0.0.1 -p "$PORT"; then
  echo "Postgres already running on $PORT"
else
  mkdir -p /tmp/ssa-pg
  [ "$(id -u)" = 0 ] && chown postgres:postgres /tmp/ssa-pg
  if [ ! -f "$DATA/PG_VERSION" ]; then
    as_pg "$BIN/initdb -D $DATA -U postgres --auth=trust >/dev/null"
  fi
  as_pg "$BIN/pg_ctl -D $DATA -o '-p $PORT -k /tmp/ssa-pg -c listen_addresses=127.0.0.1' -l /tmp/ssa-pg/log.txt -w start >/dev/null"
  echo "Postgres started on $PORT"
fi

for db in ssa_dev ssa_test; do
  if ! psql -h 127.0.0.1 -p "$PORT" -U postgres -tAc "select 1 from pg_database where datname='$db'" | grep -q 1; then
    psql -h 127.0.0.1 -p "$PORT" -U postgres -qc "create database $db"
    echo "created $db"
  fi
done

if [ ! -f .env.local ]; then
  cat > .env.local <<EOF
DATABASE_URL=postgres://postgres@127.0.0.1:$PORT/ssa_dev
DATABASE_URL_UNPOOLED=postgres://postgres@127.0.0.1:$PORT/ssa_dev
SESSION_SECRET=local-development-secret-change-me-0123456789abcdef
SETUP_CODE=local-setup-code
EOF
  echo "wrote .env.local for local development"
fi
