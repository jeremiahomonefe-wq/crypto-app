#!/bin/sh
# Applies all migrations to a throwaway local Postgres (with Supabase-style roles stubbed) and runs the ledger tests.
# Usage: createdb crypto_test && DB=crypto_test sh supabase/tests/run.sh
set -e
DB=${DB:-crypto_test}
psql -q -d "$DB" -v ON_ERROR_STOP=1 -f "$(dirname "$0")/00_supabase_stub.sql"
for f in "$(dirname "$0")"/../migrations/*.sql; do psql -q -d "$DB" -v ON_ERROR_STOP=1 -f "$f"; done
for t in "$(dirname "$0")"/*.test.sql; do psql -q -d "$DB" -f "$t" | grep -v '^$'; done
