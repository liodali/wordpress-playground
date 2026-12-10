<?php
// Rewrites bench-target.php with the given value and a modification time in the past.
$target = __DIR__ . '/bench-target.php';
file_put_contents($target, '<?php return ' . intval($_GET['v']) . ';');
touch($target, time() - intval($_GET['age']));
echo 'ok';
