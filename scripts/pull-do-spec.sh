#!/usr/bin/env bash
set -euo pipefail

# Pull the latest App Platform specification for daywalker-api-service from DigitalOcean.
# This script can be run standalone or automatically via git pre-commit hook.

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET_FILE="${REPO_ROOT}/.do/app.yaml"
APP_NAME="${DO_APP_NAME:-daywalker-api-service}"
DO_APP_ID="${DO_APP_ID:-}"
STAGE_GIT="${STAGE_GIT:-0}"

# Process command-line flags
for arg in "$@"; do
  case "$arg" in
    --stage)
      STAGE_GIT=1
      ;;
    --strict)
      STRICT=1
      ;;
    --help|-h)
      echo "Usage: $0 [--stage] [--strict]"
      echo "  --stage   Stage .do/app.yaml in git if modified"
      echo "  --strict  Exit with error if doctl fails (default: warn and continue)"
      exit 0
      ;;
  esac
done

handle_warn_or_fail() {
  local msg="$1"
  if [ "${STRICT:-0}" = "1" ]; then
    echo "❌ [doctl error] ${msg}" >&2
    exit 1
  else
    echo "⚠️  [doctl warning] ${msg}" >&2
    exit 0
  fi
}

# 1. Check if doctl is installed
if ! command -v doctl >/dev/null 2>&1; then
  handle_warn_or_fail "doctl CLI is not installed or not in PATH. Skipping .do/app.yaml sync."
fi

# 2. Resolve App ID if not explicitly provided
if [ -z "$DO_APP_ID" ]; then
  # Attempt to query doctl apps list
  if ! APP_LIST_OUTPUT="$(doctl apps list --format ID,Spec.Name --no-header 2>&1)"; then
    handle_warn_or_fail "Unable to list DigitalOcean apps (check auth/connectivity). Skipping sync.\nDetails: ${APP_LIST_OUTPUT}"
  fi

  DO_APP_ID="$(echo "$APP_LIST_OUTPUT" | awk -v name="$APP_NAME" '$2==name {print $1}' | head -n 1)"

  if [ -z "$DO_APP_ID" ]; then
    handle_warn_or_fail "Could not find an app named '${APP_NAME}' in DigitalOcean account."
  fi
fi

# 3. Fetch app spec to a temporary file
TEMP_SPEC="$(mktemp "${TMPDIR:-/tmp}/do-app-spec.XXXXXX.yaml")"
cleanup() {
  rm -f "$TEMP_SPEC"
}
trap cleanup EXIT

if ! doctl apps spec get "$DO_APP_ID" > "$TEMP_SPEC" 2>&1; then
  SPEC_ERROR="$(cat "$TEMP_SPEC")"
  handle_warn_or_fail "Failed to retrieve app spec for '${APP_NAME}' (${DO_APP_ID}).\nDetails: ${SPEC_ERROR}"
fi

# 4. Validate fetched content
if [ ! -s "$TEMP_SPEC" ]; then
  handle_warn_or_fail "Retrieved app spec is empty."
fi

if ! grep -q -E '(name:|services:|databases:)' "$TEMP_SPEC"; then
  handle_warn_or_fail "Retrieved content does not appear to be a valid App Platform spec."
fi

# 5. Ensure directory exists and check for changes
mkdir -p "$(dirname "$TARGET_FILE")"

if [ -f "$TARGET_FILE" ] && cmp -s "$TEMP_SPEC" "$TARGET_FILE"; then
  echo "✓ [doctl] .do/app.yaml is already up to date."
else
  mv "$TEMP_SPEC" "$TARGET_FILE"
  echo "✓ [doctl] Successfully pulled latest .do/app.yaml for '${APP_NAME}'."
fi

# 6. Stage in git if requested (e.g. during pre-commit)
if [ "$STAGE_GIT" = "1" ] && command -v git >/dev/null 2>&1; then
  if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    git add "$TARGET_FILE"
    echo "✓ [doctl] Staged .do/app.yaml for commit."
  fi
fi
