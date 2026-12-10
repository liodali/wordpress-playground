#!/bin/bash
# Prints the macOS footprint of a 6-worker CLI server as requests accumulate,
# split into WebAssembly memory ("App-Specific Tag 16") and large native
# allocations ("Malloc Large"). Every thread collects garbage each second.
#
# Usage: footprint-growth.sh <layoutDir> <port> [phpVersion]
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
LAYOUT=$(cd "$1" && pwd)
PORT=$2
PHP=${3:-8.4}
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
caffeinate -u -t 5 &
caffeinate -i -s -w $$ &
(
	cd "$TMP"
	PLAYGROUND_NO_JSPI_RESPAWN=1 TMPDIR="$TMP" BENCH_FORCE_GC=1 node --expose-gc \
		--import "$HERE/wasm-mode-preload.mjs" "$LAYOUT/packages/playground/cli/cli.js" \
		server --php="$PHP" --wp=7.2 --port="$PORT" --workers=6 --login > server.log 2>&1 &
)
until grep -q "Ready!" "$TMP/server.log" 2>/dev/null; do sleep 1; done
PID=$(lsof -ti "tcp:$PORT" -sTCP:LISTEN | head -1)
count=0
for target in 12 120 600 1200; do
	while [ $count -lt $target ]; do
		curl -s -b "$TMP/cookies" -c "$TMP/cookies" -o /dev/null "http://127.0.0.1:$PORT/"
		count=$((count + 1))
	done
	sleep 3
	echo "$count requests: $(footprint -p "$PID" |
		grep -E 'phys_footprint:|Malloc Large|App-Specific Tag 16' |
		awk '{$1=$1};1' | tr '\n' ';')"
done
kill "$PID"
