#!/usr/bin/env bash
# Pošle změny v JavaScriptu do telefonů přes EAS Update – bez nového APK.
#   ./update.sh "popis změny"
# Telefon si aktualizaci stáhne při spuštění aplikace a použije ji při dalším spuštění.
#
# Nový APK (./eas.sh build -p android --profile apk) je potřeba jen při změně nativní části:
# nová knihovna s nativním kódem, oprávnění, ikona, verze Expo SDK. Pak zvyš "version"
# i "android.versionCode" v app.json – aktualizace se doručí jen aplikaci se stejnou verzí
# (runtimeVersion = verze aplikace), takže se do starého APK nedostane nekompatibilní kód.
# Pro běžné aktualizace verzi NEMĚŇ.
cd "$(dirname "$0")"
if [ -z "$1" ]; then
  echo 'Použití: ./update.sh "popis změny"'
  exit 1
fi
if [ -n "$(git status --porcelain)" ]; then
  echo "Pozor: v projektu jsou necommitnuté změny – odešlou se také."
fi
exec ./eas.sh update --channel apk --environment preview --platform android --message "$1" --non-interactive
