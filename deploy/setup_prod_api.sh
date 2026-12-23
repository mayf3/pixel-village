#!/usr/bin/env bash
# Deploy and start the Pixel Village Studio shared SQLite API on prod-root.
# Usage: ./deploy/setup_prod_api.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
HOST="${HOST:-prod-root}"
REMOTE_APP="/opt/pixel-village"
REMOTE_DATA="/var/lib/pixel-village"
PORT="${PORT:-18830}"

echo "== 1. Upload server.py, workbench.manifest.json, and systemd unit =="
ssh -o ProxyCommand=none -o ConnectTimeout=15 "$HOST" "sudo -n mkdir -p $REMOTE_APP $REMOTE_DATA && sudo -n chown -R root-operator:root-operator $REMOTE_APP $REMOTE_DATA"
COPYFILE_DISABLE=1 tar -C "$ROOT" -cf - server.py workbench.manifest.json deploy/pixel-village-api.service \
  | ssh -o ProxyCommand=none -o ConnectTimeout=15 "$HOST" "tar -C $REMOTE_APP -xf -"

echo "== 2. Install & start systemd service (port $PORT) =="
ssh -o ProxyCommand=none -o ConnectTimeout=15 "$HOST" "
  set -e
  sudo -n cp $REMOTE_APP/deploy/pixel-village-api.service /etc/systemd/system/pixel-village-api.service
  sudo -n systemctl daemon-reload
  sudo -n systemctl enable --now pixel-village-api.service
  sudo -n systemctl status --no-pager -l pixel-village-api.service | head -n 12
"

echo "== 3. Health check =="
ssh -o ProxyCommand=none -o ConnectTimeout=15 "$HOST" "python3 -c 'import http.client; c=http.client.HTTPConnection(\"127.0.0.1\", $PORT, timeout=5); c.request(\"GET\", \"/api/health\"); r=c.getresponse(); print(r.status, r.read().decode())'"

echo "== Done! Add the Nginx snippet from deploy/nginx-village-api.conf and reload nginx. =="
