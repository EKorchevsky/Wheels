#!/usr/bin/env bash
set -euo pipefail

export GIT_TERMINAL_PROMPT=0
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
export DBUS_SESSION_BUS_ADDRESS="${DBUS_SESSION_BUS_ADDRESS:-unix:path=$XDG_RUNTIME_DIR/bus}"

HOME="${HOME:?HOME is not set}"
APP_DIR="${APP_DIR:-$HOME/dnd-shop}"
CHECKOUT="${CHECKOUT:-$APP_DIR/app}"
OPS_DIR="${OPS_DIR:-$APP_DIR/ops}"
STATE_DIR="${STATE_DIR:-$APP_DIR/.deploy-state}"
REPO_URL="${REPO_URL:-https://github.com/EKorchevsky/Wheels.git}"
REPO_SLUG="${REPO_SLUG:-EKorchevsky/Wheels}"
BRANCH="${BRANCH:-main}"

mkdir -p "$STATE_DIR"
exec 9>"$STATE_DIR/poll.lock"
if ! flock -n 9; then
  echo "$(date -Is) another poll-deploy is running; skipping"
  exit 0
fi

if [[ ! -d "$CHECKOUT/.git" ]]; then
  echo "$(date -Is) cloning $REPO_URL -> $CHECKOUT"
  git clone --branch "$BRANCH" --single-branch "$REPO_URL" "$CHECKOUT"
fi

git -C "$CHECKOUT" fetch --quiet origin "$BRANCH"
REMOTE_SHA="$(git -C "$CHECKOUT" rev-parse "origin/$BRANCH")"

DEPLOYED_SHA="$(cat "$STATE_DIR/deployed-sha" 2>/dev/null || true)"
ATTEMPTED_SHA="$(cat "$STATE_DIR/attempted-sha" 2>/dev/null || true)"
if [[ "${1:-}" == "--force" ]]; then
  ATTEMPTED_SHA=""
fi

if [[ "$REMOTE_SHA" == "$DEPLOYED_SHA" ]]; then
  echo "$(date -Is) up to date at $REMOTE_SHA"
  exit 0
fi

if [[ "$REMOTE_SHA" == "$ATTEMPTED_SHA" ]]; then
  echo "$(date -Is) $REMOTE_SHA already attempted and failed; waiting for a new commit"
  exit 0
fi

open_failure_issue() {
  local sha="$1" logfile="$2"
  local short subject author commit_date tail_log existing url
  short="${sha:0:12}"
  subject="$(git -C "$CHECKOUT" log -1 --format=%s "$sha" 2>/dev/null || echo unknown)"
  author="$(git -C "$CHECKOUT" log -1 --format='%an <%ae>' "$sha" 2>/dev/null || echo unknown)"
  commit_date="$(git -C "$CHECKOUT" log -1 --format=%cI "$sha" 2>/dev/null || echo unknown)"
  tail_log="$(tail -n 120 "$logfile" 2>/dev/null || true)"
  tail_log="${tail_log:0:12000}"

  if ! command -v gh >/dev/null 2>&1; then
    echo "$(date -Is) gh CLI not available; cannot open failure ticket" >&2
    return 0
  fi

  existing="$(gh issue list --repo "$REPO_SLUG" --state open --search "$short in:title" \
    --json number --jq '.[0].number // empty' 2>/dev/null || true)"
  if [[ -n "$existing" ]]; then
    echo "$(date -Is) failure ticket already exists: #$existing"
    return 0
  fi

  local body
  body="$(cat <<EOF
Automated deploy of main failed on the host.

- Commit: $sha
- Subject: $subject
- Author: $author
- Commit date: $commit_date
- Host: $(hostname)
- Time: $(date -Is)
- Log: $logfile

The previous deployment is still running. This SHA will not be retried until a new commit lands on main.

<details><summary>deploy log (tail)</summary>

~~~
$tail_log
~~~

</details>
EOF
)"

  if url="$(gh issue create --repo "$REPO_SLUG" \
      --title "Deploy failed: $short $subject" \
      --body "$body" 2>&1)"; then
    echo "$(date -Is) opened failure ticket: $url"
  else
    echo "$(date -Is) could not open failure ticket: $url" >&2
  fi
}

echo "$(date -Is) deploying $REMOTE_SHA"
printf '%s\n' "$REMOTE_SHA" > "$STATE_DIR/attempted-sha"
git -C "$CHECKOUT" reset --hard "$REMOTE_SHA"

LOG_FILE="$STATE_DIR/deploy-${REMOTE_SHA}.log"
set +e
REPO_ROOT="$CHECKOUT" "$OPS_DIR/deploy.sh" 2>&1 | tee "$LOG_FILE"
RC=${PIPESTATUS[0]}
set -e

if [[ "$RC" -eq 0 ]]; then
  printf '%s\n' "$REMOTE_SHA" > "$STATE_DIR/deployed-sha"
  echo "$(date -Is) deployed $REMOTE_SHA"
  rm -f "$STATE_DIR"/deploy-*.log
else
  open_failure_issue "$REMOTE_SHA" "$LOG_FILE"
  echo "$(date -Is) deploy failed for $REMOTE_SHA; not retrying until a new commit lands" >&2
  exit 1
fi
