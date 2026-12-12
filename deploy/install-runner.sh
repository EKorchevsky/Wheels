#!/usr/bin/env bash
set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/EKorchevsky/Wheels}"
RUNNER_DIR="${RUNNER_DIR:-$HOME/actions-runner}"
RUNNER_NAME="${RUNNER_NAME:-$(hostname)-dnd-shop}"
RUNNER_LABELS="${RUNNER_LABELS:-dnd-shop}"

if [[ -z "${RUNNER_TOKEN:-}" ]]; then
  echo "ERROR: set RUNNER_TOKEN to a repo runner registration token." >&2
  echo "Get one at: ${REPO_URL}/settings/actions/runners/new" >&2
  echo "Usage: RUNNER_TOKEN=XXXX ./deploy/install-runner.sh" >&2
  exit 1
fi

for cmd in curl tar systemctl; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "ERROR: required command not found: $cmd" >&2
    exit 1
  fi
done

if [[ "$(id -u)" -eq 0 ]]; then
  echo "ERROR: run as the non-root user that owns the Podman services." >&2
  exit 1
fi

mkdir -p "$RUNNER_DIR"
cd "$RUNNER_DIR"

if [[ ! -x ./config.sh ]]; then
  echo "==> Resolving latest actions/runner release"
  RELEASE_JSON="$(curl -fsSL https://api.github.com/repos/actions/runner/releases/latest)"
  DOWNLOAD_URL="$(printf '%s' "$RELEASE_JSON" \
    | grep -oE '"browser_download_url": *"[^"]*actions-runner-linux-x64-[0-9.]+\.tar\.gz"' \
    | head -n1 | cut -d'"' -f4)"
  if [[ -z "$DOWNLOAD_URL" ]]; then
    echo "ERROR: could not find a linux-x64 runner download URL." >&2
    exit 1
  fi
  echo "==> Downloading $DOWNLOAD_URL"
  curl -fsSL -o actions-runner.tar.gz "$DOWNLOAD_URL"
  tar xzf actions-runner.tar.gz
  rm -f actions-runner.tar.gz
fi

echo "==> Configuring runner $RUNNER_NAME for $REPO_URL"
./config.sh \
  --url "$REPO_URL" \
  --token "$RUNNER_TOKEN" \
  --name "$RUNNER_NAME" \
  --labels "$RUNNER_LABELS" \
  --unattended \
  --replace

SYSTEMD_USER_DIR="$HOME/.config/systemd/user"
mkdir -p "$SYSTEMD_USER_DIR"
cat > "$SYSTEMD_USER_DIR/github-runner.service" <<EOF
[Unit]
Description=GitHub Actions runner for ${REPO_URL}

[Service]
Type=simple
WorkingDirectory=${RUNNER_DIR}
ExecStart=${RUNNER_DIR}/run.sh
Restart=always
RestartSec=5

[Install]
WantedBy=default.target
EOF

systemctl --user daemon-reload
systemctl --user enable --now github-runner.service

if ! loginctl enable-linger "$USER" 2>/dev/null; then
  echo "NOTE: could not enable lingering; ask root to run: loginctl enable-linger $USER" >&2
fi

echo
echo "Runner installed as a systemd user service."
echo "Check: systemctl --user status github-runner.service"
echo "It will appear at: ${REPO_URL}/settings/actions/runners"
