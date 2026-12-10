<?php
// Benchmark status endpoint: reports this PHP instance's OPcache state.
$status = function_exists('opcache_get_status') ? opcache_get_status(false) : false;
$stats = is_array($status) && isset($status['opcache_statistics']) ? $status['opcache_statistics'] : array();
$memory = is_array($status) && isset($status['memory_usage']) ? $status['memory_usage'] : array();
$file_cache = ini_get('opcache.file_cache');
$file_cache_entries = 0;
if ($file_cache && is_dir($file_cache)) {
	foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator($file_cache, FilesystemIterator::SKIP_DOTS)) as $entry) {
		$file_cache_entries++;
	}
}
header('Content-Type: application/json');
echo json_encode(array(
	'pid' => getmypid(),
	'php' => PHP_VERSION,
	'sapi' => PHP_SAPI,
	'shm_enabled' => is_array($status) && $status['opcache_enabled'],
	'file_cache' => $file_cache,
	'file_cache_only' => (bool) ini_get('opcache.file_cache_only'),
	'file_cache_entries' => $file_cache_entries,
	'legacy_file_cache_dir_exists' => is_dir('/internal/shared/opcache'),
	'revalidate_freq' => ini_get('opcache.revalidate_freq'),
	'cached_scripts' => isset($stats['num_cached_scripts']) ? $stats['num_cached_scripts'] : null,
	'hits' => isset($stats['hits']) ? $stats['hits'] : null,
	'misses' => isset($stats['misses']) ? $stats['misses'] : null,
	'oom_restarts' => isset($stats['oom_restarts']) ? $stats['oom_restarts'] : null,
	'hash_restarts' => isset($stats['hash_restarts']) ? $stats['hash_restarts'] : null,
	'cache_full' => is_array($status) ? !empty($status['cache_full']) : null,
	'used_memory' => isset($memory['used_memory']) ? $memory['used_memory'] : null,
	'wasted_memory' => isset($memory['wasted_memory']) ? $memory['wasted_memory'] : null,
));
