#!/bin/sh
# Copy the app (index.html, favicon.svg, css/, src/) into a Hugo site at
# <site-root>/static/project/curveland/app/. Safe to rerun; replaces only that folder.
set -eu
[ $# -eq 1 ] || { echo "usage: $0 <site-root>" >&2; exit 1; }
site=$(cd "$1" && pwd)
[ -f "$site/hugo.toml" ] || { echo "error: $site has no hugo.toml" >&2; exit 1; }
here=$(cd "$(dirname "$0")/.." && pwd)
dest="$site/static/project/curveland/app"
rm -rf "$dest"
mkdir -p "$dest"
cp "$here/index.html" "$here/favicon.svg" "$dest/"
cp -r "$here/css" "$here/src" "$dest/"
echo "Installed to $dest"
