#!/usr/bin/env bash
# Pasang entri desktop GNOME Claude GUI + ikon tema user. Idempoten.
set -euo pipefail

APP_ID="ai.claudecode.gui"
ICON_NAME="claude-code-gui"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DESKTOP_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

APPIMAGE="${1:-}"
if [[ -z "$APPIMAGE" ]]; then
  # Default: AppImage terbaru di release/
  APPIMAGE="$(ls -t "$DESKTOP_DIR"/release/*.AppImage 2>/dev/null | head -n 1 || true)"
fi
if [[ -z "$APPIMAGE" || ! -f "$APPIMAGE" ]]; then
  echo "AppImage tidak ditemukan. Build dulu: npm run dist:desktop" >&2
  echo "atau berikan path AppImage sebagai argumen." >&2
  exit 1
fi
APPIMAGE_ABS="$(realpath "$APPIMAGE")"
chmod +x "$APPIMAGE_ABS"

APPS_DIR="$HOME/.local/share/applications"
ICONS_512="$HOME/.local/share/icons/hicolor/512x512/apps"
ICONS_256="$HOME/.local/share/icons/hicolor/256x256/apps"
mkdir -p "$APPS_DIR" "$ICONS_512" "$ICONS_256"

if [[ -f "$DESKTOP_DIR/build/icon-512.png" ]]; then
  cp "$DESKTOP_DIR/build/icon-512.png" "$ICONS_512/$ICON_NAME.png"
fi
if [[ -f "$DESKTOP_DIR/build/icon-256.png" ]]; then
  cp "$DESKTOP_DIR/build/icon-256.png" "$ICONS_256/$ICON_NAME.png"
fi
if [[ -f "$DESKTOP_DIR/build/icon.png" && ! -f "$ICONS_512/$ICON_NAME.png" ]]; then
  cp "$DESKTOP_DIR/build/icon.png" "$ICONS_512/$ICON_NAME.png"
fi

DESKTOP_FILE="$APPS_DIR/claude-code-gui.desktop"
cat > "$DESKTOP_FILE" <<EOF
[Desktop Entry]
Type=Application
Version=1.0
Name=Claude GUI
GenericName=Claude Code GUI
Comment=Antarmuka grafis lokal untuk Claude Code CLI (server SDK 9Router)
Exec="$APPIMAGE_ABS" %U
Icon=$ICON_NAME
Terminal=false
Categories=Development;
StartupWMClass=$APP_ID
StartupNotify=true
EOF
chmod 644 "$DESKTOP_FILE"

echo "Terpasang: $DESKTOP_FILE"
echo "AppImage:  $APPIMAGE_ABS"
echo "Ikon tema: $ICON_NAME"
