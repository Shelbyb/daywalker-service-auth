#!/usr/bin/env bash
#
# Copy the full database (schema + data + Prisma migration history) from one
# PostgreSQL instance to another, e.g. local Docker -> DigitalOcean Managed PostgreSQL.
#
# Usage:
#   TARGET_DATABASE_URL="postgresql://doadmin:...@db-xxx.db.ondigitalocean.com:25060/defaultdb?sslmode=require" \
#     npm run db:transfer
#
# Optional:
#   SOURCE_DATABASE_URL  defaults to DATABASE_URL from .env
#   PG_CLIENT_IMAGE      Docker image providing pg_dump/pg_restore
#                        (default postgres:<source major version>-alpine)
#
# Notes:
#   - Use the DIRECT connection string for the target (port 25060), not the
#     connection pool (25061). pg_restore needs a session-mode connection.
#   - Create the DigitalOcean cluster with the same or a newer PostgreSQL major
#     version than the source (local docker-compose uses 16).
#   - The target database must be empty. Create a fresh database in the
#     DigitalOcean control panel if needed.
#   - pg_dump must be the same or newer major version than the source server,
#     so the tools run from a Docker image unless a new enough local pg_dump exists.
#   - A copy of the dump is kept in ./backups (git-ignored).

set -euo pipefail

cd "$(dirname "$0")/../.."

if [[ -z "${SOURCE_DATABASE_URL:-}" && -f .env ]]; then
  SOURCE_DATABASE_URL="$(grep -E '^DATABASE_URL=' .env | head -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//')"
fi
: "${SOURCE_DATABASE_URL:?SOURCE_DATABASE_URL (or DATABASE_URL in .env) is required}"
: "${TARGET_DATABASE_URL:?TARGET_DATABASE_URL is required}"

# libpq does not understand Prisma's `schema` query parameter; strip it.
to_libpq_url() {
  local url="$1"
  url="$(echo "$url" | sed -E 's/([?&])schema=[^&]*&?/\1/; s/[?&]$//')"
  echo "$url"
}

redact() { echo "$1" | sed -E 's#(://[^:]+:)[^@]+@#\1****@#'; }

SRC="$(to_libpq_url "$SOURCE_DATABASE_URL")"
DST="$(to_libpq_url "$TARGET_DATABASE_URL")"

if [[ "$SRC" == "$DST" ]]; then
  echo "Source and target are the same database. Aborting." >&2
  exit 1
fi

# Decide whether to use local client tools or Docker. The dump tools should match
# the source server's major version: older can't dump it, newer may emit settings
# an older target rejects.
to_docker_host() { echo "$1" | sed -E 's#@(localhost|127\.0\.0\.1)([:/])#@host.docker.internal\2#'; }
SOURCE_MAJOR="$(psql "$SRC" -Atc 'SHOW server_version_num' 2>/dev/null | cut -c1-2 || true)"
if [[ -z "$SOURCE_MAJOR" ]] && command -v docker > /dev/null; then
  SOURCE_MAJOR="$(docker run --rm postgres:17-alpine psql "$(to_docker_host "$SRC")" -Atc 'SHOW server_version_num' | cut -c1-2)"
fi
: "${SOURCE_MAJOR:?Could not connect to the source database}"
PG_CLIENT_IMAGE="${PG_CLIENT_IMAGE:-postgres:${SOURCE_MAJOR}-alpine}"
LOCAL_MAJOR="$(pg_dump --version 2>/dev/null | sed -E 's/.* ([0-9]+)\..*/\1/' || true)"

if [[ -n "$LOCAL_MAJOR" && "$LOCAL_MAJOR" == "$SOURCE_MAJOR" ]]; then
  run_pg() { "$@"; }
  SRC_FOR_TOOL="$SRC"
  DST_FOR_TOOL="$DST"
  DUMP_DIR="$(pwd)/backups"
  TOOL_DUMP_DIR="$DUMP_DIR"
  echo "Using local PostgreSQL client tools (v$LOCAL_MAJOR)."
else
  command -v docker > /dev/null || { echo "Docker is required (local pg_dump is missing or too old)." >&2; exit 1; }
  DUMP_DIR="$(pwd)/backups"
  TOOL_DUMP_DIR="/backups"
  run_pg() { docker run --rm -v "$DUMP_DIR:/backups" "$PG_CLIENT_IMAGE" "$@"; }
  # Containers reach the host's localhost via host.docker.internal
  SRC_FOR_TOOL="$(to_docker_host "$SRC")"
  DST_FOR_TOOL="$(to_docker_host "$DST")"
  echo "Using PostgreSQL client tools from Docker image $PG_CLIENT_IMAGE."
fi

mkdir -p "$DUMP_DIR"

echo
echo "Source: $(redact "$SRC")"
echo "Target: $(redact "$DST")"
echo

# Refuse to restore into a non-empty database
TARGET_TABLES="$(run_pg psql "$DST_FOR_TOOL" -Atc "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'")"
if [[ "$TARGET_TABLES" != "0" ]]; then
  echo "Target database already has $TARGET_TABLES table(s) in schema 'public'. Aborting to avoid overwriting data." >&2
  echo "Point TARGET_DATABASE_URL at a new, empty database." >&2
  exit 1
fi

read -r -p "Copy all data from source to target? Type 'yes' to continue: " CONFIRM
[[ "$CONFIRM" == "yes" ]] || { echo "Aborted."; exit 1; }

STAMP="$(date +%Y%m%d-%H%M%S)"
DUMP_NAME="transfer-$STAMP.dump"

echo "Dumping source..."
run_pg pg_dump "$SRC_FOR_TOOL" --format=custom --no-owner --no-acl --file="$TOOL_DUMP_DIR/$DUMP_NAME"

echo "Restoring into target (single transaction; rolls back entirely on any error)..."
run_pg pg_restore --dbname="$DST_FOR_TOOL" --no-owner --no-acl --single-transaction "$TOOL_DUMP_DIR/$DUMP_NAME"

echo
echo "Verifying row counts..."
COUNT_SQL="SELECT string_agg(t.relname || '=' || t.n, ' ' ORDER BY t.relname) FROM (
  SELECT c.relname, (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM public.%I', c.relname), false, true, '')))[1]::text AS n
  FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
  WHERE ns.nspname = 'public' AND c.relkind = 'r'
) t"
SRC_COUNTS="$(run_pg psql "$SRC_FOR_TOOL" -Atc "$COUNT_SQL")"
DST_COUNTS="$(run_pg psql "$DST_FOR_TOOL" -Atc "$COUNT_SQL")"
echo "Source: $SRC_COUNTS"
echo "Target: $DST_COUNTS"

if [[ "$SRC_COUNTS" == "$DST_COUNTS" ]]; then
  echo
  echo "✅ Transfer complete. Dump kept at backups/$DUMP_NAME"
  echo "   Next: set DATABASE_URL in production to the target and run 'npm run db:deploy' on future releases."
else
  echo
  echo "❌ Row counts differ between source and target. Inspect the output above." >&2
  exit 1
fi
