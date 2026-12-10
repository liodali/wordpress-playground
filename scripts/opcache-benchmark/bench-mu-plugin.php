<?php
// Benchmark probe: names the PHP worker that handled the request and, when
// OPcache keeps a shared-memory cache, the cache generation and hit counts.
header('X-Bench-Pid: ' . getmypid());
$bench_status = function_exists('opcache_get_status') ? opcache_get_status(false) : false;
if (is_array($bench_status) && isset($bench_status['opcache_statistics'])) {
	$s = $bench_status['opcache_statistics'];
	header('X-Bench-Opcache: ' . $s['start_time'] . ',' . $s['hits'] . ',' . $s['misses'] . ',' . $s['num_cached_scripts']);
}
