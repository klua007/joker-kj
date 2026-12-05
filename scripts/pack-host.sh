#!/data/data/com.termux/files/usr/bin/bash

set -e

cd ~/lua

OUT="$HOME/lua-host.zip"

rm -f "$OUT"

zip -0 -yr "$OUT" . \
  -x "node_modules/*"

echo
echo "======================================"
echo "✅ ZIP DA HOST PRONTO"
echo "======================================"
ls -lh "$OUT"
echo
echo "$OUT"
