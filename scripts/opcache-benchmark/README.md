# OPcache benchmark

These scripts compare two builds of the Playground CLI server and the
Playground website, for example a trunk build that keeps OPcache in a file
cache and a build that keeps it in memory. They measure real servers: every
run starts a fresh `cli.js server` process or a fresh Chromium with the built
website.

[results/summary.md](results/summary.md) holds the results for the
memory-only OPcache change.

## Prepare the builds

Build each variant from its own commit in the same checkout, then freeze the
output. On APFS, `cp -c` makes copy-on-write clones that take no extra space
until a later build overwrites the originals.

```bash
# Once per variant, e.g. trunk as "baseline", then the change as "candidate".
npx nx run-many -t build -p playground-cli php-wasm-node \
  php-wasm-node-7-4 php-wasm-node-8-0 php-wasm-node-8-1 php-wasm-node-8-2 \
  php-wasm-node-8-3 php-wasm-node-8-4 php-wasm-node-8-5 # and the other CLI deps
node scripts/opcache-benchmark/make-cli-layout.mjs . /tmp/bench/cli-baseline
npx nx build playground-website
cp -Rc dist/packages/playground/wasm-wordpress-net /tmp/bench/web-baseline
```

`make-cli-layout.mjs` copies the built CLI and its workspace packages and
links third-party packages from `node_modules`. The layout keeps working
after the checkout changes.

## Run

Run nothing else on the machine meanwhile. Each runner keeps macOS in full
wake (`macos.mjs`). Dark wake runs CPU work at about half speed, and
`caffeinate -i` alone does not prevent sleep from it. Every
run order alternates between the variants, so slow drift affects them alike.

```bash
cd scripts/opcache-benchmark
CLI=baseline:/tmp/bench/cli-baseline,candidate:/tmp/bench/cli-candidate
WEB=baseline:/tmp/bench/web-baseline,candidate:/tmp/bench/web-candidate
WOO="/,/shop/,/wp-admin/admin.php?page=wc-settings,/wp-admin/admin.php?page=wc-status,/wp-admin/post-new.php"

node bench-cli.mjs --out=cli.jsonl --layouts=$CLI
node bench-web.mjs --out=web.jsonl --sites=$WEB
node bench-cli.mjs --out=cli-woo.jsonl --scenario=woocommerce --reps=2 \
  --php=8.4,7.4 --samples=20 --plugin-zip=woocommerce.zip "--urls=$WOO" \
  --layouts=$CLI,candidate128:/tmp/bench/cli-candidate:--php-ini+opcache.memory_consumption+128+--php-ini+opcache.max_accelerated_files+10000
node bench-web.mjs --out=web-woo.jsonl --scenario=woocommerce --reps=2 \
  --php=8.4,7.4 --samples=20 --plugin-zip=woocommerce.zip "--urls=$WOO" --sites=$WEB
node bench-cli.mjs --out=cli-rotation.jsonl --scenario=rotation --reps=1 \
  --php=8.5,8.0,7.4 --rotation-requests=850 --layouts=$CLI
node bench-web.mjs --out=web-rotation.jsonl --scenario=rotation --reps=1 \
  --php=8.5,8.0,7.4,next --rotation-requests=900 --sites=$WEB
node bench-cli.mjs --out=cli-memory.jsonl --scenario=memory --force-gc --reps=2 \
  --php=8.5,8.0,7.4 --modes=jspi --samples=20 --layouts=$CLI
node bench-runtime.mjs --out=runtime.jsonl --layouts=$CLI --iterations=10
./footprint-growth.sh /tmp/bench/cli-candidate 9613

# Trunk's file cache and no OPcache, on the candidate build.
node make-cli-layout.mjs ../.. /tmp/bench/cli-filecache
node use-file-cache.mjs /tmp/bench/cli-filecache
node bench-cli.mjs --out=cli-no-opcache.jsonl --php=8.5,8.0,7.4 \
  --layouts=baseline:/tmp/bench/cli-filecache,candidate:/tmp/bench/cli-candidate,nocache:/tmp/bench/cli-candidate:--php-ini+opcache.enable+0+--php-ini+opcache.enable_cli+0

node summarize.mjs cli.jsonl > results/cli.md
```

The `verify-*.mjs` scripts check behavior, not speed:

- `verify-node.mjs <layout>`: PHP entry points, edits, rotation, and the CLI
  SAPI, in every version and async mode.
- `verify-cli-server.mjs <layout>`: host-side edits seen by every worker,
  PHP child processes, and no OPcache files on the host disk.
- `verify-web.mjs <site>`: edits, PHP child processes, and second PHP
  instances in the browser.

## What a run measures

Every run installs WordPress 7.2 with the same blueprint:

- `status.php`, which reports each PHP worker's OPcache state;
- `bench-mu-plugin.php`, a must-use plugin that adds response headers naming
  the PHP worker and its OPcache start time and hit counts;
- `DISABLE_WP_CRON` and `WP_HTTP_BLOCK_EXTERNAL`, so cron and update checks
  add no requests.

The CLI runs with `--login` and its default 6 workers.

**Main scenario** (and named variants such as `woocommerce` or `memory`):

- startup until ready;
- the first page view and the first request on each worker;
- warm samples of each URL after a warm-up;
- concurrent `/` requests: 12 clients on the CLI, 4 in the browser.

**Memory:**

- the PHP linear memory of each worker's current runtime;
- the JavaScript heap of each thread;
- the macOS physical footprint and its lifetime peak. The footprint, unlike
  RSS, also counts compressed pages.

`--force-gc` collects garbage every second in every thread. It slows
requests, so it is kept out of the timing scenarios.

**Rotation scenario:** one PHP worker serves 850–1000 sequential requests, so
it rotates to a new runtime after every 400. The OPcache start time header
gives the exact rotation requests.

**Async mode:** `--modes=asyncify` hides `WebAssembly.Suspending`.

- On the CLI, `wasm-mode-preload.mjs` reports the async mode of the module
  each worker instantiated.
- In the browser, `static-server.mjs` serves every script with JSPI hidden and
  logs which PHP `.wasm` the browser downloaded.
