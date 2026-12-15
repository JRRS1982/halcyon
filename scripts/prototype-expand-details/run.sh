#!/usr/bin/env bash
# PROTOTYPE — throwaway (prototype/expand-details). One command to see the
# "expand all details" variants on the real /transactions page, with no real
# Supabase and no shared database:
#   1. a scratch Postgres container (halcyon-proto-expand-pg, port 5448)
#   2. migrations + a seed of ~20 transactions for the e2e mock user
#   3. the e2e mock Supabase Auth server (port 54391)
#   4. next dev on http://localhost:3291
# Sign in as test@example.com / e2e-password-123, then open
# http://localhost:3291/transactions?variant=1&details=1
# Remove the database afterwards: docker rm -f halcyon-proto-expand-pg
set -euo pipefail
cd "$(dirname "$0")/../.."

PG_NAME=halcyon-proto-expand-pg
PG_PORT=5448
MOCK_PORT=54391
APP_PORT=3291
URL="postgresql://postgres:postgres@localhost:${PG_PORT}/halcyon_test_proto_expand?schema=public"

if ! docker ps --format '{{.Names}}' | grep -qx "$PG_NAME"; then
  docker rm -f "$PG_NAME" >/dev/null 2>&1 || true
  docker run -d --name "$PG_NAME" -e POSTGRES_USER=postgres \
    -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=halcyon_test_proto_expand \
    -p "127.0.0.1:${PG_PORT}:5432" postgres:16-alpine >/dev/null
  until docker exec "$PG_NAME" pg_isready -U postgres >/dev/null 2>&1; do sleep 1; done
  sleep 2
fi

export DATABASE_URL="$URL" DIRECT_URL="$URL"
pnpm exec prisma migrate deploy
pnpm exec tsx scripts/prototype-expand-details/seed.ts

MOCK_SUPABASE_PORT=$MOCK_PORT node tests/e2e/_mock/supabase.mjs &
MOCK_PID=$!
trap 'kill $MOCK_PID 2>/dev/null' EXIT

NEXT_PUBLIC_SUPABASE_URL="http://localhost:${MOCK_PORT}" \
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_test_anon_key_for_e2e \
SUPABASE_SECRET_KEY=sb_secret_test_key_for_e2e \
HIBP_RANGE_URL="http://localhost:${MOCK_PORT}/range/" \
NEXT_TELEMETRY_DISABLED=1 \
  pnpm exec next dev -p "$APP_PORT"
