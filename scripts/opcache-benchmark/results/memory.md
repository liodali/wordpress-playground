## Playground CLI server: memory scenario

### Startup to ready (ms)

| PHP | mode | baseline median [min–max] | candidate median [min–max] | Δ candidate | runs |
| --- | ---- | ------------------------- | -------------------------- | ----------- | ---- |
| 8.5 | jspi | 5951 [5804–6098]          | 5291 [5186–5396]           | -11.1%      | 2/2  |
| 8.0 | jspi | 6105 [5807–6403]          | 5238 [5203–5274]           | -14.2%      | 2/2  |
| 7.4 | jspi | 5700 [5673–5728]          | 5168 [4997–5339]           | -9.3%       | 2/2  |

### First page view (ms)

| PHP | mode | baseline median [min–max] | candidate median [min–max] | Δ candidate | runs |
| --- | ---- | ------------------------- | -------------------------- | ----------- | ---- |
| 8.5 | jspi | 988 [981–994]             | 914 [889–939]              | -7.4%       | 2/2  |
| 8.0 | jspi | 1041 [1036–1046]          | 944 [943–944]              | -9.3%       | 2/2  |
| 7.4 | jspi | 1060 [1050–1071]          | 944 [911–976]              | -11.0%      | 2/2  |

### First request per worker (ms)

| PHP | mode | baseline median [min–max] | candidate median [min–max] | Δ candidate | runs |
| --- | ---- | ------------------------- | -------------------------- | ----------- | ---- |
| 8.5 | jspi | 438 [433–444]             | 289 [287–291]              | -34.0%      | 2/2  |
| 8.0 | jspi | 479 [479–479]             | 307 [300–314]              | -35.9%      | 2/2  |
| 7.4 | jspi | 491 [490–492]             | 350 [318–381]              | -28.8%      | 2/2  |

### Warm `/` median (ms)

| PHP | mode | baseline median [min–max] | candidate median [min–max] | Δ candidate | runs |
| --- | ---- | ------------------------- | -------------------------- | ----------- | ---- |
| 8.5 | jspi | 385 [385–385]             | 76.2 [75.9–76.6]           | -80.2%      | 2/2  |
| 8.0 | jspi | 409 [409–409]             | 103 [102–103]              | -74.9%      | 2/2  |
| 7.4 | jspi | 427 [426–427]             | 110 [110–110]              | -74.3%      | 2/2  |

### Warm `/wp-admin/` median (ms)

| PHP | mode | baseline median [min–max] | candidate median [min–max] | Δ candidate | runs |
| --- | ---- | ------------------------- | -------------------------- | ----------- | ---- |
| 8.5 | jspi | 417 [413–421]             | 87.8 [87.6–88.0]           | -78.9%      | 2/2  |
| 8.0 | jspi | 455 [450–461]             | 115 [114–116]              | -74.8%      | 2/2  |
| 7.4 | jspi | 491 [486–495]             | 141 [140–141]              | -71.3%      | 2/2  |

### Concurrent `/` throughput (req/s)

| PHP | mode | baseline median [min–max] | candidate median [min–max] | Δ candidate | runs |
| --- | ---- | ------------------------- | -------------------------- | ----------- | ---- |
| 8.5 | jspi | 14.4 [14.4–14.4]          | 65.2 [60.0–70.4]           | 353.2%      | 2/2  |
| 8.0 | jspi | 13.4 [13.3–13.4]          | 52.5 [52.4–52.6]           | 293.3%      | 2/2  |
| 7.4 | jspi | 12.7 [12.7–12.8]          | 49.0 [48.8–49.1]           | 284.9%      | 2/2  |

### Concurrent `/` median latency (ms)

| PHP | mode | baseline median [min–max] | candidate median [min–max] | Δ candidate | runs |
| --- | ---- | ------------------------- | -------------------------- | ----------- | ---- |
| 8.5 | jspi | 795 [793–798]             | 162 [161–163]              | -79.6%      | 2/2  |
| 8.0 | jspi | 847 [846–849]             | 217 [217–218]              | -74.4%      | 2/2  |
| 7.4 | jspi | 895 [891–899]             | 234 [232–235]              | -73.9%      | 2/2  |

### PHP linear memory per worker after load (MiB)

| PHP | mode | baseline median [min–max] | candidate median [min–max] | Δ candidate | runs |
| --- | ---- | ------------------------- | -------------------------- | ----------- | ---- |
| 8.5 | jspi | 159 [159–159]             | 117 [117–117]              | -26.7%      | 2/2  |
| 8.0 | jspi | 133 [133–133]             | 108 [108–108]              | -18.5%      | 2/2  |
| 7.4 | jspi | 133 [133–133]             | 107 [107–107]              | -19.8%      | 2/2  |

### PHP linear memory, all workers (MiB)

| PHP | mode | baseline median [min–max] | candidate median [min–max] | Δ candidate | runs |
| --- | ---- | ------------------------- | -------------------------- | ----------- | ---- |
| 8.5 | jspi | 956 [956–956]             | 798 [786–809]              | -16.5%      | 2/2  |
| 8.0 | jspi | 797 [797–797]             | 738 [728–749]              | -7.3%       | 2/2  |
| 7.4 | jspi | 797 [797–797]             | 740 [717–763]              | -7.1%       | 2/2  |

### JavaScript heap in use, all threads (MiB)

| PHP | mode | baseline median [min–max] | candidate median [min–max] | Δ candidate | runs |
| --- | ---- | ------------------------- | -------------------------- | ----------- | ---- |
| 8.5 | jspi | 356 [356–356]             | 360 [356–363]              | 1.0%        | 2/2  |
| 8.0 | jspi | 334 [333–335]             | 335 [334–335]              | 0.1%        | 2/2  |
| 7.4 | jspi | 338 [333–343]             | 335 [332–338]              | -0.9%       | 2/2  |

### Process physical footprint after load (MiB)

| PHP | mode | baseline median [min–max] | candidate median [min–max] | Δ candidate | runs |
| --- | ---- | ------------------------- | -------------------------- | ----------- | ---- |
| 8.5 | jspi | 1401 [1346–1455]          | 2722 [2717–2726]           | 94.3%       | 2/2  |
| 8.0 | jspi | 1659 [1245–2072]          | 2499 [2492–2505]           | 50.6%       | 2/2  |
| 7.4 | jspi | 1300 [1289–1310]          | 2501 [2488–2514]           | 92.5%       | 2/2  |

### Process physical footprint peak (MiB)

| PHP | mode | baseline median [min–max] | candidate median [min–max] | Δ candidate | runs |
| --- | ---- | ------------------------- | -------------------------- | ----------- | ---- |
| 8.5 | jspi | 2547 [2536–2557]          | 2722 [2717–2726]           | 6.9%        | 2/2  |
| 8.0 | jspi | 2325 [2293–2356]          | 2499 [2493–2505]           | 7.5%        | 2/2  |
| 7.4 | jspi | 2278 [2275–2281]          | 2501 [2488–2514]           | 9.8%        | 2/2  |

### Process RSS after load (MiB)

| PHP | mode | baseline median [min–max] | candidate median [min–max] | Δ candidate | runs |
| --- | ---- | ------------------------- | -------------------------- | ----------- | ---- |
| 8.5 | jspi | 1497 [1453–1541]          | 2727 [2722–2732]           | 82.2%       | 2/2  |
| 8.0 | jspi | 1718 [1343–2092]          | 2505 [2499–2511]           | 45.8%       | 2/2  |
| 7.4 | jspi | 1373 [1371–1375]          | 2508 [2495–2520]           | 82.6%       | 2/2  |

### Warm latency distribution, pooled samples (ms)

| PHP | mode | URL          | baseline p50 / p90 / p99 / max | candidate p50 / p90 / p99 / max |
| --- | ---- | ------------ | ------------------------------ | ------------------------------- |
| 8.5 | jspi | `/`          | 385 / 393 / 399 / 402          | 76.2 / 80.8 / 84.5 / 84.9       |
| 8.5 | jspi | `/wp-admin/` | 418 / 435 / 462 / 470          | 87.8 / 94.5 / 101 / 102         |
| 8.0 | jspi | `/`          | 409 / 418 / 423 / 425          | 103 / 108 / 113 / 115           |
| 8.0 | jspi | `/wp-admin/` | 453 / 471 / 483 / 487          | 115 / 121 / 127 / 129           |
| 7.4 | jspi | `/`          | 426 / 441 / 446 / 446          | 110 / 113 / 120 / 121           |
| 7.4 | jspi | `/wp-admin/` | 489 / 506 / 524 / 529          | 140 / 145 / 149 / 151           |

## Cache verification

| platform | variant   | runs | modes loaded | SHM cache on | file cache entries | cached scripts / worker | hits / worker | used SHM (MiB) | OOM or hash restarts | cache full |
| -------- | --------- | ---- | ------------ | ------------ | ------------------ | ----------------------- | ------------- | -------------- | -------------------- | ---------- |
| cli      | baseline  | 6    | jspi→jspi ×6 | 0/36         | 620–620            | –                       | –             | –              | 0                    | 0          |
| cli      | candidate | 6    | jspi→jspi ×6 | 36/36        | 0.0–0.0            | 613–620                 | 18349–21109   | 31.2–31.6      | 0                    | 0          |
