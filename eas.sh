#!/usr/bin/env bash
# Spustí EAS CLI (cloudové sestavení APK) s Node z nvm.
#   ./eas.sh login                          – přihlášení k účtu expo.dev (jednou)
#   ./eas.sh build -p android --profile apk – sestavení APK
cd "$(dirname "$0")"
NODE_BIN=$(ls -d "$HOME"/.nvm/versions/node/v*/bin 2>/dev/null | sort -V | tail -1)
export PATH="$NODE_BIN:$PATH"
exec npx --yes eas-cli@latest "$@"
