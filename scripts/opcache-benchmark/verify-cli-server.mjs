// Verifies OPcache behavior in the Playground CLI server: host-side edits seen
// by every worker, PHP child processes, and no OPcache files on the host disk.
// Usage: node verify-cli-server.mjs <layoutDir> [versions] [modes]
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const here = path.dirname(new URL(import.meta.url).pathname);
const [
	layout,
	versionList = '8.5,8.4,8.3,8.2,8.1,8.0,7.4',
	modeList = 'jspi,asyncify',
] = process.argv.slice(2);
const WORKERS = 6;
let port = 9950;

for (const php of versionList.split(',')) {
	for (const mode of modeList.split(',')) {
		const result = { php, mode };
		const tmp = fs.mkdtempSync(
			path.join(os.tmpdir(), 'opcache-verify-cli-')
		);
		const mounted = path.join(tmp, 'mounted');
		fs.mkdirSync(mounted);
		writeValue(mounted, 1, 60);
		fs.writeFileSync(
			path.join(mounted, 'run.php'),
			`<?php $v = require __DIR__ . '/value.php'; $s = opcache_get_status(false);
			echo json_encode(array('v' => $v, 'pid' => getmypid(), 'cached' => opcache_is_script_cached(__DIR__ . '/value.php'),
			'hits' => $s['opcache_statistics']['hits']));`
		);
		fs.utimesSync(
			path.join(mounted, 'run.php'),
			new Date(Date.now() - 60000),
			new Date(Date.now() - 60000)
		);
		const blueprintPath = path.join(tmp, 'blueprint.json');
		fs.writeFileSync(
			blueprintPath,
			JSON.stringify({
				steps: [
					['bench-status.php', 'status.php'],
					['bench-target.php', null],
					['bench-spawn.php', 'verify-spawn.php'],
				].map(([name, source]) => ({
					step: 'writeFile',
					path: `/wordpress/${name}`,
					data: source
						? fs.readFileSync(path.join(here, source), 'utf8')
						: '<?php return 7;',
				})),
			})
		);
		const child = spawn(
			process.execPath,
			[
				'--import',
				path.join(here, 'wasm-mode-preload.mjs'),
				path.join(layout, 'packages/playground/cli/cli.js'),
				'server',
				`--php=${php}`,
				'--wp=7.2',
				`--port=${port}`,
				`--workers=${WORKERS}`,
				`--mount=${mounted}:/wordpress/bench-mount`,
				`--blueprint=${blueprintPath}`,
			],
			{
				env: {
					...process.env,
					TMPDIR: tmp,
					PLAYGROUND_NO_JSPI_RESPAWN: '1',
					BENCH_HIDE_JSPI: mode === 'asyncify' ? '1' : '0',
				},
				stdio: ['ignore', 'pipe', 'pipe'],
			}
		);
		let output = '';
		const modes = [];
		child.stderr.on('data', (chunk) => {
			output += chunk;
			for (const m of String(chunk).matchAll(
				/\[bench-wasm\] thread=\d+ mode=(\w+)/g
			))
				modes.push(m[1]);
		});
		const exited = new Promise((resolve) => child.on('exit', resolve));
		try {
			await new Promise((resolve, reject) => {
				child.stdout.on('data', (chunk) => {
					output += chunk;
					if (output.includes('Ready!')) resolve();
				});
				exited.then(() => reject(new Error(output.slice(-1500))));
			});
			const origin = `http://127.0.0.1:${port}`;
			const get = async (url) => {
				const response = await fetch(origin + url, {
					redirect: 'manual',
				});
				const text = await response.text();
				try {
					return JSON.parse(text);
				} catch {
					return text.slice(0, 200);
				}
			};
			await get('/');
			const before = [];
			for (let i = 0; i < 2 * WORKERS; i++)
				before.push(await get('/bench-mount/run.php'));
			writeValue(mounted, 2, 0);
			const after = [];
			for (let i = 0; i < 2 * WORKERS; i++)
				after.push(await get('/bench-mount/run.php'));
			result.beforeEdit = summarize(before);
			result.afterEdit = summarize(after);
			result.spawn = await get('/bench-spawn.php');
			result.status = await get('/bench-status.php');
			result.hostOpcacheFiles = listFiles(tmp).filter((f) =>
				/opcache|\.bin$/.test(f)
			).length;
			result.modes = modes;
		} catch (error) {
			result.error = String(error?.stack ?? error).slice(0, 1500);
		} finally {
			child.kill('SIGTERM');
			await exited;
			fs.rmSync(tmp, { recursive: true, force: true });
			port++;
		}
		console.log(JSON.stringify(result));
	}
}

function writeValue(dir, value, ageSeconds) {
	const file = path.join(dir, 'value.php');
	fs.writeFileSync(file, `<?php return ${value};`);
	const time = new Date(Date.now() - ageSeconds * 1000);
	fs.utimesSync(file, time, time);
}

function summarize(responses) {
	return {
		values: [...new Set(responses.map((r) => r.v))],
		workers: new Set(responses.map((r) => r.pid)).size,
		cachedResponses: responses.filter((r) => r.cached).length,
		total: responses.length,
	};
}

function listFiles(dir) {
	return fs.readdirSync(dir, { recursive: true }).map(String);
}
