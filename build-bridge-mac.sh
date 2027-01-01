#!/bin/bash
# Mac only: builds bridge/mac (the now-playing reader) from one fixed version of mediaremote-adapter.
# Needs Xcode's command line tools and cmake.
set -euo pipefail
cd "$(dirname "$0")"
COMMIT=ca788dc4375c50433e64c7891a8002eda2018a3d # v0.9.1
SRC="$(mktemp -d)"
trap 'rm -rf "$SRC"' EXIT
git -C "$SRC" init -q
git -C "$SRC" fetch -q --depth 1 https://github.com/ungive/mediaremote-adapter.git "$COMMIT"
git -C "$SRC" checkout -q FETCH_HEAD
cmake -S "$SRC" -B "$SRC/build" -DCMAKE_BUILD_TYPE=Release
cmake --build "$SRC/build"
rm -rf bridge/mac
mkdir -p bridge/mac
cp -R "$SRC/build/MediaRemoteAdapter.framework" bridge/mac/
cp "$SRC/bin/mediaremote-adapter.pl" bridge/mac/
cp "$SRC/LICENSE" bridge/mac/mediaremote-adapter-LICENSE.txt
# only for checking that it works; not shipped
mkdir -p bridge/mac-test
cp "$SRC/build/MediaRemoteAdapterTestClient" bridge/mac-test/
