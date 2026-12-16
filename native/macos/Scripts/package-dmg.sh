#!/bin/bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
MACOS_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
ROOT_DIR="$(cd "$MACOS_DIR/../.." && pwd)"
APP_DIR="$MACOS_DIR/build/Inkfinch.app"
PROJECT_VERSION="$(node -p "require('$ROOT_DIR/package.json').version")"
OUTPUT_DIR="$MACOS_DIR/dist"
OUTPUT="$OUTPUT_DIR/Inkfinch-${PROJECT_VERSION}-native-macos-arm64.dmg"

if [[ ! -d "$APP_DIR" ]]; then
  echo "error: built app bundle is missing at $APP_DIR" >&2
  echo "run './Scripts/build-app.sh' first" >&2
  exit 1
fi

ARCHITECTURES="$(lipo -archs "$APP_DIR/Contents/MacOS/Inkfinch")"
if [[ "$ARCHITECTURES" != "arm64" ]]; then
  echo "error: expected an arm64 executable, found: $ARCHITECTURES" >&2
  exit 1
fi

STAGE_DIR="$(mktemp -d)"
trap 'rm -rf "$STAGE_DIR"' EXIT
cp -R "$APP_DIR" "$STAGE_DIR/Inkfinch.app"
ln -s /Applications "$STAGE_DIR/Applications"

mkdir -p "$OUTPUT_DIR"
rm -f "$OUTPUT"
hdiutil create \
  -volname "Inkfinch" \
  -srcfolder "$STAGE_DIR" \
  -ov \
  -format UDBZ \
  "$OUTPUT" >/dev/null

echo "Built $OUTPUT"
echo "  size:    $(du -h "$OUTPUT" | awk '{print $1}')"
echo "  sha256:  $(shasum -a 256 "$OUTPUT" | awk '{print $1}')"
