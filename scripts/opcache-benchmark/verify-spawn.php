<?php
// Starts a PHP child process and reports the OPcache state it runs with.
// OPcache skips files changed in the last two seconds, so the required file
// gets a modification time in the past first.
$target = __DIR__ . '/bench-target.php';
touch($target, time() - 60);
$code = 'for ($i = 0; $i < 3; $i++) { require "' . $target . '"; }'
	. ' $s = opcache_get_status(false);'
	. ' echo json_encode(array(PHP_SAPI, $s["opcache_enabled"], $s["opcache_statistics"]["hits"],'
	. ' ini_get("opcache.file_cache"), opcache_is_script_cached("' . $target . '")));';
$process = proc_open(array('php', '-r', $code), array(1 => array('pipe', 'w'), 2 => array('pipe', 'w')), $pipes);
$out = stream_get_contents($pipes[1]);
$err = stream_get_contents($pipes[2]);
$exit = proc_close($process);
header('Content-Type: application/json');
echo json_encode(array('exit' => $exit, 'out' => json_decode($out), 'raw' => $out, 'err' => $err));
