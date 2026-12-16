#!/bin/bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
MACOS_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
ROOT_DIR="$(cd "$MACOS_DIR/../.." && pwd)"
RENDERER_DIR="$ROOT_DIR/native/shared/editor/dist"
ICON_SOURCE="$ROOT_DIR/build/icon.png"
APP_DIR="$MACOS_DIR/build/Inkfinch.app"
PROJECT_VERSION="$(node -p "require('$ROOT_DIR/package.json').version")"
INFO_VERSION="$(plutil -extract CFBundleShortVersionString raw -o - "$MACOS_DIR/Resources/Info.plist")"
INFO_RELEASE_TAG="$(plutil -extract InkfinchReleaseTag raw -o - "$MACOS_DIR/Resources/Info.plist")"
BUILD_RELEASE_TAG="${INKFINCH_RELEASE_TAG:-$INFO_RELEASE_TAG}"

if [[ "$INFO_VERSION" != "$PROJECT_VERSION" ]]; then
  echo "error: Info.plist version $INFO_VERSION does not match project version $PROJECT_VERSION" >&2
  exit 1
fi

RELEASE_TAG_PREFIX="v${PROJECT_VERSION}-native."
if [[ "$BUILD_RELEASE_TAG" != "$RELEASE_TAG_PREFIX"* ]] || \
   [[ ! "${BUILD_RELEASE_TAG#"$RELEASE_TAG_PREFIX"}" =~ ^[1-9][0-9]*$ ]]; then
  echo "error: release tag $BUILD_RELEASE_TAG must match v${PROJECT_VERSION}-native.N" >&2
  exit 1
fi

if [[ ! -f "$RENDERER_DIR/index.html" ]]; then
  echo "error: shared renderer is missing at $RENDERER_DIR/index.html" >&2
  echo "run 'npm run build:native:renderer' from $ROOT_DIR first" >&2
  exit 1
fi

if [[ ! -f "$ICON_SOURCE" ]]; then
  echo "error: application icon is missing at $ICON_SOURCE" >&2
  exit 1
fi

cd "$MACOS_DIR"
swift build -c release
BIN_DIR="$(swift build -c release --show-bin-path)"
EXECUTABLE="$BIN_DIR/Inkfinch"

if [[ ! -x "$EXECUTABLE" ]]; then
  echo "error: built executable not found at $EXECUTABLE" >&2
  exit 1
fi

rm -rf "$APP_DIR"
mkdir -p "$APP_DIR/Contents/MacOS" "$APP_DIR/Contents/Resources/Renderer"

cp "$EXECUTABLE" "$APP_DIR/Contents/MacOS/Inkfinch"
chmod 755 "$APP_DIR/Contents/MacOS/Inkfinch"
cp "$MACOS_DIR/Resources/Info.plist" "$APP_DIR/Contents/Info.plist"
if [[ "$BUILD_RELEASE_TAG" != "$INFO_RELEASE_TAG" ]]; then
  /usr/libexec/PlistBuddy \
    -c "Set :InkfinchReleaseTag $BUILD_RELEASE_TAG" \
    "$APP_DIR/Contents/Info.plist"
fi
printf 'APPL????' > "$APP_DIR/Contents/PkgInfo"
cp -R "$RENDERER_DIR/." "$APP_DIR/Contents/Resources/Renderer/"

TEMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TEMP_DIR"' EXIT
ICONSET="$TEMP_DIR/AppIcon.iconset"
mkdir -p "$ICONSET"
sips -z 16 16 "$ICON_SOURCE" --out "$ICONSET/icon_16x16.png" >/dev/null
sips -z 32 32 "$ICON_SOURCE" --out "$ICONSET/icon_16x16@2x.png" >/dev/null
sips -z 32 32 "$ICON_SOURCE" --out "$ICONSET/icon_32x32.png" >/dev/null
sips -z 64 64 "$ICON_SOURCE" --out "$ICONSET/icon_32x32@2x.png" >/dev/null
sips -z 128 128 "$ICON_SOURCE" --out "$ICONSET/icon_128x128.png" >/dev/null
sips -z 256 256 "$ICON_SOURCE" --out "$ICONSET/icon_128x128@2x.png" >/dev/null
sips -z 256 256 "$ICON_SOURCE" --out "$ICONSET/icon_256x256.png" >/dev/null
sips -z 512 512 "$ICON_SOURCE" --out "$ICONSET/icon_256x256@2x.png" >/dev/null
sips -z 512 512 "$ICON_SOURCE" --out "$ICONSET/icon_512x512.png" >/dev/null
cp "$ICON_SOURCE" "$ICONSET/icon_512x512@2x.png"
iconutil -c icns "$ICONSET" -o "$APP_DIR/Contents/Resources/AppIcon.icns"

plutil -lint "$APP_DIR/Contents/Info.plist" >/dev/null
codesign --force --deep --sign - "$APP_DIR" >/dev/null
codesign --verify --deep --strict "$APP_DIR"

echo "Built $APP_DIR"
echo "  release:    $BUILD_RELEASE_TAG"
echo "  executable: $(du -h "$APP_DIR/Contents/MacOS/Inkfinch" | awk '{print $1}')"
echo "  renderer:   $(du -sh "$APP_DIR/Contents/Resources/Renderer" | awk '{print $1}')"
echo "  bundle:     $(du -sh "$APP_DIR" | awk '{print $1}')"
