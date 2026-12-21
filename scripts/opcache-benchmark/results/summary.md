# Memory-only OPcache: benchmark summary

**Baseline:** trunk `9c64073`, which keeps OPcache in a file cache under
`/internal/shared/opcache`. On the CLI, that directory is on the host disk.

**Candidate:** the same checkout with OPcache in shared memory for PHP
7.4–8.5 and PHP next, including PHP 7.4 and 8.0 rebuilt with
`HAVE_SHM_MMAP_ANON`.

Detailed tables: [cli.md](cli.md), [website.md](website.md),
[woocommerce.md](woocommerce.md), [rotation.md](rotation.md),
[memory.md](memory.md), [runtime-startup.md](runtime-startup.md),
[no-opcache.md](no-opcache.md).

## Environment

- Apple M4 Max (16 cores), 48 GB RAM, macOS, on AC power, in full wake.
- Node.js 24.21.0 and Chromium 149 (Playwright 1.61, headless).
- WordPress 7.2 with SQLite.
    - The CLI installs the release zip.
    - The website uses its bundled build.
- Every run installs the same blueprint:
    - a status endpoint,
    - a must-use plugin that adds headers naming the worker and the OPcache
      state,
    - `DISABLE_WP_CRON` and `WP_HTTP_BLOCK_EXTERNAL`.
- **CLI:** `cli.js server --login` with the default 6 workers.
- **Website:** a single-origin build served as static files, with up to 2
  PHP instances (the default).

### How the runs were made

- Each variant's runs alternate order with the other's, on the same build
  output frozen at both commits.
- The async mode is set explicitly and checked in every run:
    - The CLI preload reports whether each worker instantiated the JSPI or the
      Asyncify build.
    - The static server logs which PHP `.wasm` the browser downloaded.
- Runs from two periods are excluded, because their timings are invalid:
    - a period when macOS idle-slept;
    - a period in dark wake, which runs CPU work at roughly half speed.

## Runs and samples

| Scenario                                                                   | Independent runs                 | Samples per run                                                                                                                  |
| -------------------------------------------------------------------------- | -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| CLI main: 7 versions × JSPI and Asyncify × 2 variants                      | 3 each (84)                      | 18 first requests (3 per worker); per URL (`/`, `/wp-admin/`) 12 warm-up and 60 samples; 240 concurrent requests from 12 clients |
| Website main: 8 versions (with next) × 2 modes × 2 variants                | 3 each (96)                      | 3 first requests per URL; per URL 10 warm-up and 60 samples; 120 concurrent requests from 4 clients                              |
| WooCommerce 11.3.1: PHP 8.4 and 7.4 × 2 modes                              | 2 each (CLI: 3 variants, web: 2) | 5 URLs, each with 12 (CLI) or 10 (web) warm-up and 20 samples                                                                    |
| Rotation: CLI with 1 worker (8.5, 8.0, 7.4), website (8.5, 8.0, 7.4, next) | 1 each                           | 850 (CLI) or 900 (web) sequential requests, two rotations                                                                        |
| Memory with garbage collection forced every second (8.5, 8.0, 7.4, JSPI)   | 2 each                           | as CLI main, 20 samples per URL                                                                                                  |
| Runtime startup in Node.js                                                 | 10 each                          | 1                                                                                                                                |
| CLI without OPcache: 8.5, 8.0, 7.4 × 2 modes × 3 variants                  | 3 each (54)                      | as CLI main                                                                                                                      |

Every value below is the median of the per-run medians. The ranges span all
versions and modes. The detailed tables give each configuration's min–max and
pooled p50/p90/p99/max.

## Results

| Metric                                          | Baseline (file cache) | Candidate (memory) | Change            |
| ----------------------------------------------- | --------------------- | ------------------ | ----------------- |
| CLI warm `/`                                    | 361–424 ms            | 72–109 ms          | **−74 to −81%**   |
| CLI warm `/wp-admin/`                           | 397–485 ms            | 83–135 ms          | **−72 to −80%**   |
| CLI concurrent throughput                       | 12.9–14.3 req/s       | 48–72 req/s        | **+273 to +408%** |
| CLI first request on each worker                | 429–499 ms            | 297–384 ms         | −22 to −38%       |
| CLI startup to ready                            | 5.6–6.7 s             | 5.1–5.7 s          | −1 to −19%        |
| CLI PHP linear memory per worker                | 133–159 MiB           | 107–120 MiB        | −9 to −29%        |
| CLI process footprint peak (6 workers)          | 2448–2764 MiB         | 2658–2932 MiB      | +6 to +10%        |
| Website warm `/`                                | 67–84 ms              | 54–73 ms           | **−7 to −21%**    |
| Website warm `/wp-admin/`                       | 81–126 ms             | 66–111 ms          | −8 to −18%        |
| Website concurrent throughput                   | 13–16 req/s           | 15–20 req/s        | +11 to +28%       |
| Website boot to WordPress loaded                | 1.65–1.78 s           | 1.56–1.78 s        | −6 to +4% (noise) |
| Website Chromium footprint after load           | 968–1038 MiB          | 1011–1074 MiB      | +1 to +7%         |
| WooCommerce, CLI warm pages                     | 833–1347 ms           | 180–536 ms         | −60 to −79%       |
| WooCommerce, website warm pages                 | 165–414 ms            | 124–369 ms         | −9 to −25%        |
| Rotation request, CLI with 1 worker             | 537–652 ms            | 507–657 ms         | same              |
| Rotation request, website                       | 1.39–1.65 s           | 1.37–1.55 s        | same              |
| New runtime: first script, which starts OPcache | 13–21 ms              | 19–33 ms           | +5 to +18 ms      |
| New runtime: linear memory                      | 64 MiB                | 83–98 MiB          | +19 to +34 MiB    |

### Without OPcache

A separate CLI pass compares three variants on the candidate build
([no-opcache.md](no-opcache.md)):

- trunk's file-cache settings, restored with `use-file-cache.mjs`;
- the memory cache;
- OPcache off (`--php-ini opcache.enable 0`).

The file-cache variant is within 0–7% of trunk's runs above. The memory cache
differs from its runs above by the same amount, so this is day-to-day drift.

| Metric (PHP 8.5, 8.0, 7.4)               | File cache      | OPcache off   | Memory cache  |
| ---------------------------------------- | --------------- | ------------- | ------------- |
| CLI warm `/`                             | 385–431 ms      | 201–230 ms    | 77–111 ms     |
| CLI warm `/wp-admin/`                    | 423–485 ms      | 226–267 ms    | 87–140 ms     |
| CLI concurrent throughput                | 12.6–14.6 req/s | 23–28 req/s   | 49–70 req/s   |
| CLI first page view (two unused workers) | 995–1087 ms     | 608–634 ms    | 918–981 ms    |
| CLI PHP linear memory per worker         | 133–159 MiB     | 111–133 MiB   | 107–118 MiB   |
| CLI process footprint peak (6 workers)   | 2489–2764 MiB   | 2437–2701 MiB | 2679–2932 MiB |

- **Trunk's file cache is slower than no OPcache.** Warm requests take
  1.8–1.9× as long. Every request loads and checks each cached script from
  the host disk. Which part of that costs most was not measured.
- **The memory cache is 1.9–2.7× faster than no OPcache** in warm latency
  and throughput.
- **Without OPcache, a worker's first request is the fastest.** With the memory
  cache, it costs about 50% more, because it fills the cache. From the second
  request on, the memory cache is faster.
- **Without OPcache, the footprint peak is the lowest.** The memory cache
  adds 9–11%, the file cache 0–4%.

### Memory

- **Linear memory per worker is lower.** The file cache unpacks every
  script into each request's memory. Shared memory keeps one copy. With
  WooCommerce, a worker needs 196–224 MiB instead of 331 MiB.
- **Each runtime reserves a 64 MB cache.** It is allocated with an anonymous
  `mmap()`, which Emscripten zero-fills.
    - On macOS, the untouched part compresses to almost nothing.
    - Linux was not measured; expect up to 64 MB of resident memory per
      runtime there.
- **The large "after load" footprint gap is allocator timing, not a leak.**
  Right after boot, both builds hold about 1.17 GB of large native buffers
  (`footprint-growth.sh` tracks them as "Malloc Large"). Trunk's file-cache
  reads churn memory, so it frees them within about 120 requests. The
  candidate frees them by about 600 requests. In steady state, the
  candidate's 6-worker footprint is 1.45 GB versus 1.29 GB (+12%), which
  matches the cache memory in use. That is why the "after load" footprint
  in [cli.md](cli.md) and [memory.md](memory.md) is much higher for the
  candidate.
- **No memory grows across rotations.** With forced garbage collection, one
  CLI worker after two rotations uses +3–6% (590–675 MiB versus 572–639 MiB).

### Cache capacity

The default cache is 64 MB with 1979 keys (`opcache.max_accelerated_files =
1000`). WordPress core uses 25–33 MB and about 620 scripts.

WooCommerce fills the cache after a few admin pages: 1854–1965 cached
scripts, with `cache_full` in every CLI status and in 7 of 8 website runs.
The scripts that don't fit are compiled on every request.

- **Still faster than trunk:** every WooCommerce page is faster than trunk on
  both CLI and website.
- **A larger cache barely helps:** 128 MB with 10000 files avoids the full
  cache, but is only 0–3% faster than 64 MB. It costs about 70 MiB more
  linear memory per worker.
- **The default stays:** larger sites can raise it with
  `--php-ini opcache.memory_consumption 128`.

### Rotation

A rotated runtime starts with an empty cache. The rotation request costs the
same in both variants, because creating the runtime dominates it. The
requests right after it are back at steady speed.

Rotation copies in-memory files with new modification times. This happens in
trunk too. Because of `opcache.file_update_protection`, those files aren't
cached for 2 seconds. In trunk, the same copy invalidates the file cache.

## Cache and behavior checks

- **Shared memory is on everywhere.** Every candidate status in every run
  (CLI workers, website instances, all versions and modes, PHP next) shows:
    - shared memory on, no `opcache.file_cache`, no `/internal/shared/opcache`;
    - cached scripts and hits.

    Every baseline run shows the shared-memory cache off and 570–2225 file
    cache entries.

- **Async modes are the real builds.** Each run loaded the requested JSPI or
  Asyncify build, checked from the module exports or the downloaded `.wasm`,
  in Node and in Chromium.
- **Node entry points cache scripts and see edits.** This holds for all
  versions × modes (`verify-node.mjs`):
    - `php.run()` with code and with a script path, `php.runStream()`,
      `PHPRequestHandler.request()`, and `php.cli()` (CLI SAPI) all cache
      scripts and hit the cache;
    - a changed file runs on the next request;
    - a rotated runtime starts empty and caches again.
- **The CLI server sees host edits and writes nothing to disk**
  (`verify-cli-server.mjs`):
    - each of the 6 workers caches separately;
    - a host-side edit to a mounted file shows on every worker at the next
      request;
    - a `proc_open('php')` child runs the CLI SAPI with the shared-memory cache;
    - the CLI temp directory holds no OPcache files.
- **The website sees edits and gives each instance its own cache**
  (`verify-web.mjs`):
    - edits show at once;
    - a second PHP instance, created by concurrent requests, has its own cache;
    - PHP child processes use the shared-memory cache.
- **PHP 5.2 is unchanged:** same binaries, legacy `php.ini`, no OPcache.

## Issues found that also exist on trunk

- **`php.cli()` after `php.run()` crashes:** calling them on the same runtime
  (without rotation) fails with "null function or function signature
  mismatch".
- **PHP next Asyncify child processes fail on the website:** `proc_open()`
  fails with "Failed to fetch".
- **CLI startup sometimes fails:** it occasionally reports `fetch failed`
  while resolving the WordPress release. The runner retries the boot.
- **The website has one slow request per run:** warm `/` has one ~1.9 s
  request per run on every version, in both variants.

## Not covered

- **Linux and Windows:** memory and latency were not measured there.
- **The two-origin website:** the production website setup, with a separate
  WordPress origin, was not benchmarked.
- **Runs per configuration:** the WooCommerce scenario has 2 runs and the
  rotation scenario 1.
