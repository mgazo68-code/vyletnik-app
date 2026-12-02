#!/usr/bin/env bash
# Spustí vývojový server Expo s Node z nvm (bez ohledu na prefix v ~/.npmrc).
cd "$(dirname "$0")"
NODE_BIN=$(ls -d "$HOME"/.nvm/versions/node/v*/bin 2>/dev/null | sort -V | tail -1)
if [ -z "$NODE_BIN" ]; then echo "Node z nvm nenalezen – spusť: nvm install --lts"; exit 1; fi
export PATH="$NODE_BIN:$PATH"
export REACT_NATIVE_PACKAGER_HOSTNAME=miga.taild47e7b.ts.net
echo "Node $(node -v) – QR kód naskenuj v Expo Go (Tailscale musí být zapnutý)"
exec npx expo start "$@"
