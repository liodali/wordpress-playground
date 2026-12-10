## Playground CLI server (1 worker): rotation scenario

A PHP instance rotates to a new runtime after 400 requests. The rotation request creates
the runtime before it runs; with an in-memory cache, the new runtime also compiles every
script again. Request positions come from the OPcache start time header.

| PHP | mode     | variant   | runs | steady median (ms) | rotation requests (ms) | next 10 median (ms) | footprint (MiB) |
| --- | -------- | --------- | ---- | ------------------ | ---------------------- | ------------------- | --------------- |
| 8.5 | asyncify | baseline  | 1    | 380                | 537, 540               | 374                 | 580             |
| 8.5 | asyncify | candidate | 1    | 80.4               | 572, 538               | 81.8                | 791             |
| 8.5 | jspi     | baseline  | 1    | 365                | 586, 578               | 369                 | 576             |
| 8.5 | jspi     | candidate | 1    | 69.7               | 592, 531               | 75.9                | 901             |
| 8.0 | asyncify | baseline  | 1    | 399                | 540, 555               | 402                 | 527             |
| 8.0 | asyncify | candidate | 1    | 90.3               | 603, 518               | 91.8                | 721             |
| 8.0 | jspi     | baseline  | 1    | 405                | 587, 609               | 397                 | 528             |
| 8.0 | jspi     | candidate | 1    | 96.4               | 540, 534               | 94.9                | 923             |
| 7.4 | asyncify | baseline  | 1    | 417                | 622, 584               | 418                 | 524             |
| 7.4 | asyncify | candidate | 1    | 94.1               | 531, 507               | 94.0                | 733             |
| 7.4 | jspi     | baseline  | 1    | 413                | 652, 607               | 427                 | 526             |
| 7.4 | jspi     | candidate | 1    | 103                | 576, 657               | 105                 | 1109            |

## Playground website (Chromium): rotation scenario

A PHP instance rotates to a new runtime after 400 requests. The rotation request creates
the runtime before it runs; with an in-memory cache, the new runtime also compiles every
script again. Request positions come from the OPcache start time header.

| PHP  | mode     | variant   | runs | steady median (ms) | rotation requests (ms) | next 10 median (ms) | footprint (MiB) |
| ---- | -------- | --------- | ---- | ------------------ | ---------------------- | ------------------- | --------------- |
| 8.5  | asyncify | baseline  | 1    | 73.6               | 1426, 1408             | 74.6                | 1144            |
| 8.5  | asyncify | candidate | 1    | 60.7               | 1390, 1407             | 60.9                | 1210            |
| 8.5  | jspi     | baseline  | 1    | 67.9               | 1433, 1440             | 70.9                | 1173            |
| 8.5  | jspi     | candidate | 1    | 56.1               | 1550, 1404             | 57.7                | 1240            |
| 8.0  | asyncify | baseline  | 1    | 81.7               | 1453, 1458             | 87.2                | 1178            |
| 8.0  | asyncify | candidate | 1    | 67.3               | 1460, 1405             | 71.7                | 1250            |
| 8.0  | jspi     | baseline  | 1    | 75.4               | 1422, 1499             | 77.5                | 1190            |
| 8.0  | jspi     | candidate | 1    | 60.9               | 1396, 1407             | 61.8                | 1518            |
| 7.4  | asyncify | baseline  | 1    | 87.4               | 1630, 1550             | 89.7                | 1172            |
| 7.4  | asyncify | candidate | 1    | 71.6               | 1394, 1369             | 73.0                | 1278            |
| 7.4  | jspi     | baseline  | 1    | 89.0               | 1428, 1452             | 87.5                | 1199            |
| 7.4  | jspi     | candidate | 1    | 71.8               | 1376, 1390             | 117                 | 1256            |
| next | asyncify | baseline  | 1    | 73.7               | 1391, 1645             | 77.4                | 1158            |
| next | asyncify | candidate | 1    | 58.6               | 1396, 1505             | 62.9                | 1180            |
| next | jspi     | baseline  | 1    | 68.6               | 1616, 1396             | 118                 | 1156            |
| next | jspi     | candidate | 1    | 54.6               | 1410, 1388             | 145                 | 1271            |

## Cache verification

| platform | variant   | runs | modes loaded                       | SHM cache on | file cache entries | cached scripts / worker | hits / worker | used SHM (MiB) | OOM or hash restarts | cache full |
| -------- | --------- | ---- | ---------------------------------- | ------------ | ------------------ | ----------------------- | ------------- | -------------- | -------------------- | ---------- |
| cli      | baseline  | 6    | jspi→jspi ×3, asyncify→asyncify ×3 | 0/6          | 579–613            | –                       | –             | –              | 0                    | 0          |
| cli      | candidate | 6    | jspi→jspi ×3, asyncify→asyncify ×3 | 6/6          | 0.0–0.0            | 569–569                 | 33068–33068   | 29.0–29.3      | 0                    | 0          |
| web      | baseline  | 8    | jspi→jspi ×4, asyncify→asyncify ×4 | 0/8          | 574–574            | –                       | –             | –              | 0                    | 0          |
| web      | candidate | 8    | jspi→jspi ×4, asyncify→asyncify ×4 | 8/8          | 0.0–0.0            | 574–574                 | 62133–65583   | 25.6–25.8      | 0                    | 0          |
