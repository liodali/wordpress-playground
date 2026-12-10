<?php
// Runs bench-target.php and reports whether OPcache served it from memory.
$v = require __DIR__ . '/bench-target.php';
$s = function_exists('opcache_get_status') ? opcache_get_status(false) : false;
header('Content-Type: application/json');
echo json_encode(array(
	'v' => $v,
	'cached' => function_exists('opcache_is_script_cached') && opcache_is_script_cached(__DIR__ . '/bench-target.php'),
	'start' => is_array($s) && isset($s['opcache_statistics']) ? $s['opcache_statistics']['start_time'] : null,
	'hits' => is_array($s) && isset($s['opcache_statistics']) ? $s['opcache_statistics']['hits'] : null,
));
