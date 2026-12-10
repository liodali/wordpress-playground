// Verifies OPcache behavior through @php-wasm/node entry points.
// Usage: node verify-node.mjs <layoutDir> [versions] [modes]
// Prints one JSON line per version and async mode.
import path from 'path';

const [
	layout,
	versionList = '8.5,8.4,8.3,8.2,8.1,8.0,7.4',
	modeList = 'jspi,asyncify',
] = process.argv.slice(2);
const nm = path.resolve(layout, 'node_modules');
const { loadNodeRuntime } = await import(
	path.join(nm, '@php-wasm/node/index.js')
);
const { PHP, PHPRequestHandler, __private__dont__use } = await import(
	path.join(nm, '@php-wasm/universal/index.js')
);
const STATUS = `$s = opcache_get_status(false); $st = $s['opcache_statistics'];
	echo json_encode(['v' => $v, 'shm' => $s['opcache_enabled'], 'start' => $st['start_time'],
	'hits' => $st['hits'], 'cached' => opcache_is_script_cached('/app/lib.php'),
	'file_cache' => ini_get('opcache.file_cache'), 'dir' => is_dir('/internal/shared/opcache')]);`;
const T = 1700000000;
let processId = 1;

for (const version of versionList.split(',')) {
	for (const mode of modeList.split(',')) {
		const result = { version, mode };
		try {
			const php = await createPHP(version, mode);
			result.loadedMode = php[__private__dont__use].phpWasmAsyncMode;
			php.mkdir('/app');
			await writeLib(php, 1, 0);
			php.writeFile(
				'/app/index.php',
				`<?php $v = require '/app/lib.php'; ${STATUS}`
			);
			await php.run({ code: `<?php touch('/app/index.php', ${T});` });

			// php.run() with inline code and with a script path.
			await php.run({
				code: `<?php $v = require '/app/lib.php'; ${STATUS}`,
			});
			result.runCode = (
				await php.run({
					code: `<?php $v = require '/app/lib.php'; ${STATUS}`,
				})
			).json;
			result.runScript = (
				await php.run({ scriptPath: '/app/index.php' })
			).json;
			// Linear memory of this runtime: OPcache shared memory lives inside it.
			result.heapMiB = php[__private__dont__use].HEAPU8.length / 1048576;
			// runStream()
			const stream = await php.runStream({
				scriptPath: '/app/index.php',
			});
			result.runStream = JSON.parse(await stream.stdoutText);
			// HTTP requests through the request handler.
			const handler = new PHPRequestHandler({
				php,
				documentRoot: '/app',
				absoluteUrl: 'http://localhost',
			});
			await handler.request({ url: '/index.php' });
			result.request = (
				await handler.request({ url: '/index.php' })
			).json;
			// An edited file runs on the next request.
			await writeLib(php, 2, 60);
			result.afterEdit = (
				await php.run({ scriptPath: '/app/index.php' })
			).json;
			// Rotation: the next runtime starts a new, empty cache. Rotation
			// copies in-memory files with a new modification time, and OPcache
			// skips files changed in the last two seconds, so wait before the
			// requests that should be cached again.
			php.enableRuntimeRotation({
				recreateRuntime: () => loadRuntime(version, mode),
				maxRequests: 3,
			});
			await php.run({ code: '<?php echo 1;' });
			result.rotated = (
				await php.run({ scriptPath: '/app/index.php' })
			).json;
			await new Promise((resolve) => setTimeout(resolve, 2500));
			await php.run({ scriptPath: '/app/index.php' });
			result.afterRotation = (
				await php.run({ scriptPath: '/app/index.php' })
			).json;
			result.rotatedMode = php[__private__dont__use].phpWasmAsyncMode;
			php[Symbol.dispose]();

			// php.cli(): the CLI SAPI caches within its single request.
			const cliPHP = await createPHP(version, mode);
			cliPHP.mkdir('/app');
			await writeLib(cliPHP, 3, 0);
			const cli = await cliPHP.cli([
				'php',
				'-r',
				`for ($i = 0; $i < 3; $i++) { $v = require '/app/lib.php'; } echo PHP_SAPI, ' '; ${STATUS}`,
			]);
			const [sapi, json] = (await cli.stdoutText).split(' ');
			result.cli = {
				exitCode: await cli.exitCode,
				sapi,
				out: JSON.parse(json),
			};
		} catch (error) {
			result.error = String(error?.stack ?? error).slice(0, 2000);
		}
		console.log(JSON.stringify(result));
	}
}
process.exit(0);

async function createPHP(version, mode) {
	const php = new PHP(await loadRuntime(version, mode));
	await php.setSapiName('cli');
	return php;
}

async function loadRuntime(version, mode) {
	const descriptor = Object.getOwnPropertyDescriptor(
		WebAssembly,
		'Suspending'
	);
	if (mode === 'asyncify') delete WebAssembly.Suspending;
	try {
		return await loadNodeRuntime(version, {
			emscriptenOptions: { processId: processId++ },
		});
	} finally {
		if (descriptor)
			Object.defineProperty(WebAssembly, 'Suspending', descriptor);
	}
}

/**
 * Writes /app/lib.php with a modification time in the past, so OPcache caches
 * it. It sets the time through the filesystem rather than a PHP request,
 * because php.cli() needs a runtime that has not run a request yet.
 */
async function writeLib(php, value, secondsLater) {
	php.writeFile('/app/lib.php', `<?php return ${value};`);
	const time = (T + secondsLater) * 1000;
	php[__private__dont__use].FS.utime('/app/lib.php', time, time);
}
