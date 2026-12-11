#!/bin/sh
# Builds the website in web/ from the extension's screens (extension/popup.js and popup.css),
# so the site, the Chrome extension and the Windows app all show the same thing.
# Afterwards drag the web/ folder onto the Netlify deploys page.
set -e
cd "$(dirname "$0")"
v=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' extension/manifest.json | head -1)
cp extension/popup.js extension/popup.css extension/theme.js web/
sed "s/__VERSION__/$v/g" web/index.src.html > web/index.html
sed -i.bak "s/^const VERSION = .*/const VERSION = \"courtside-$v\";/" web/sw.js && rm web/sw.js.bak
echo "web/ built for v$v"
