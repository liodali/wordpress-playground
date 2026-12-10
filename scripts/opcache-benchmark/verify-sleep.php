<?php
// Holds a PHP instance busy so concurrent requests need another instance.
usleep(1500000);
$s = function_exists('opcache_get_status') ? opcache_get_status(false) : false;
header('Content-Type: application/json');
echo json_encode(array(
	'pid' => getmypid(),
	'start' => is_array($s) && isset($s['opcache_statistics']) ? $s['opcache_statistics']['start_time'] : null,
	'hits' => is_array($s) && isset($s['opcache_statistics']) ? $s['opcache_statistics']['hits'] : null,
	'cached' => is_array($s) && isset($s['opcache_statistics']) ? $s['opcache_statistics']['num_cached_scripts'] : null,
));
