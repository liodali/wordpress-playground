// Benchmarks the Playground CLI server across frozen build layouts.
//
// Usage:
//   node bench-cli.mjs --out=cli.jsonl --layouts=baseline:<dir>,candidate:<dir> \
//     [--php=8.5,8.4] [--modes=jspi,asyncify] [--reps=3] [--workers=6] \
//     [--scenario=main|rotation|<name>] [--samples=60] [--urls=/,/wp-admin/] \
//     [--plugin-zip=<zip>] [--rotation-requests=1000]
//
// Each layout holds a built CLI (packages/playground/cli/cli.js) and its
// packages. A layout may add server arguments after a second colon, joined
// with "+". Runs alternate the layout order on every repetition, so slow
// drift affects every layout alike. Every run starts a fresh server.
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { parseArgs } from 'util';
import { footprintKb, keepAwake, rssKb } from './macos.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);
const { values: opts } = parseArgs({
	options: {
		out: { type: 'string' },
		layouts: { type: 'string' },
		php: { type: 'string', default: '8.5,8.4,8.3,8.2,8.1,8.0,7.4' },
		modes: { type: 'string', default: 'jspi,asyncify' },
		reps: { type: 'string', default: '3' },
		workers: { type: 'string', default: '6' },
		scenario: { type: 'string', default: 'main' },
		samples: { type: 'string', default: '60' },
		wp: { type: 'string', default: '7.2' },
		'rotation-requests': { type: 'string', default: '1000' },
		urls: { type: 'string', default: '/,/wp-admin/' },
		'plugin-zip': { type: 'string' },
		// Collects garbage every second in every thread, for memory snapshots
		// without dead objects. It slows requests, so keep it out of timings.
		'force-gc': { type: 'boolean', default: false },
	},
});
// name:dir[:extra+server+args], e.g. big:dir:--php-ini+opcache.memory_consumption+128
const layouts = opts.layouts.split(',').map((spec) => {
	const [name, dir, extra] = spec.split(':');
	return {
		name,
		dir: path.resolve(dir),
		args: extra ? extra.split('+') : [],
	};
});
const workers = Number(opts.workers);
const samples = Number(opts.samples);
const children = new Set();
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'opcache-bench-cli-'));
const blueprintPath = path.join(tmpRoot, 'blueprint.json');
const extraSteps = [];
if (opts['plugin-zip']) {
	// A bundled plugin installs from next to the blueprint, without the network.
	fs.copyFileSync(opts['plugin-zip'], path.join(tmpRoot, 'plugin.zip'));
	extraSteps.push({
		step: 'installPlugin',
		pluginData: { resource: 'bundled', path: './plugin.zip' },
	});
}
fs.writeFileSync(
	blueprintPath,
	JSON.stringify({
		steps: [
			...extraSteps,
			{
				step: 'writeFile',
				path: '/wordpress/bench-status.php',
				data: fs.readFileSync(path.join(here, 'status.php'), 'utf8'),
			},
			{
				step: 'writeFile',
				path: '/wordpress/wp-content/mu-plugins/bench.php',
				data: fs.readFileSync(
					path.join(here, 'bench-mu-plugin.php'),
					'utf8'
				),
			},
			{
				step: 'defineWpConfigConsts',
				consts: { DISABLE_WP_CRON: true, WP_HTTP_BLOCK_EXTERNAL: true },
			},
		],
	})
);

async function main() {
	keepAwake();
	let port = 9700;
	for (const signal of ['SIGINT', 'SIGTERM']) {
		process.on(signal, () => {
			for (const child of children) child.kill('SIGKILL');
			process.exit(1);
		});
	}
	for (let rep = 1; rep <= Number(opts.reps); rep++) {
		for (const php of opts.php.split(',')) {
			for (const mode of opts.modes.split(',')) {
				const order = rep % 2 ? layouts : [...layouts].reverse();
				for (const layout of order) {
					const run = {
						scenario: opts.scenario,
						variant: layout.name,
						php,
						mode,
						rep,
						workers,
						startedAt: new Date().toISOString(),
						loadavg: os.loadavg(),
					};
					const started = Date.now();
					try {
						Object.assign(
							run,
							await benchmarkRun(layout, php, mode, port++)
						);
					} catch (error) {
						run.error = String(error?.stack ?? error);
					}
					fs.appendFileSync(opts.out, JSON.stringify(run) + '\n');
					console.log(
						`${new Date().toISOString()} ${opts.scenario} rep${rep} ${php} ${mode} ${layout.name}: ` +
							(run.error
								? `ERROR ${run.error.split('\n')[0]}`
								: `ok in ${Date.now() - started}ms`)
					);
				}
			}
		}
	}
	fs.rmSync(tmpRoot, { recursive: true, force: true });
}

async function benchmarkRun(layout, php, mode, port) {
	const runTmp = fs.mkdtempSync(path.join(tmpRoot, 'run-'));
	// The CLI resolves the WordPress release over the network at startup,
	// and that request fails now and then ("fetch failed"). Retry the boot.
	let server;
	let startAttempts = 0;
	while (!server) {
		try {
			startAttempts++;
			server = await startServer(layout, php, mode, port, runTmp);
		} catch (error) {
			if (startAttempts === 3) {
				throw error;
			}
		}
	}
	const client = new Client(`http://127.0.0.1:${port}`);
	try {
		const result = { startupMs: server.startupMs, startAttempts };
		result.firstView = await client.view('/');
		if (opts.scenario === 'rotation') {
			result.sequence = await client.sequence(
				'/',
				Number(opts['rotation-requests'])
			);
		} else {
			result.cold = await client.sequence('/', 3 * workers);
			result.warm = {};
			for (const url of opts.urls.split(',')) {
				await client.sequence(url, 2 * workers);
				result.warm[url] = await client.sequence(url, samples);
			}
			result.concurrent = await client.concurrent(
				'/',
				2 * workers,
				20 * workers
			);
		}
		await new Promise((resolve) => setTimeout(resolve, 1000));
		result.rssIdleKb = rssKb(server.child.pid);
		result.footprint = footprintKb(server.child.pid);
		// Linear memory of each worker's current PHP runtime, and the
		// JavaScript heap of every thread, including the main one.
		result.linearMemoryBytes = Object.values(server.linearMemory).filter(
			Boolean
		);
		result.jsHeapMiB = Object.values(server.jsHeapMiB);
		result.status = await client.statuses(
			opts.scenario === 'rotation' ? 1 : workers
		);
		result.wasmModes = server.wasmModes;
		return result;
	} finally {
		await server.stop();
	}
}

async function startServer(layout, php, mode, port, runTmp) {
	const args = [
		...(opts['force-gc'] ? ['--expose-gc'] : []),
		'--import',
		path.join(here, 'wasm-mode-preload.mjs'),
		path.join(layout.dir, 'packages/playground/cli/cli.js'),
		'server',
		`--php=${php}`,
		`--wp=${opts.wp}`,
		`--port=${port}`,
		`--workers=${opts.scenario === 'rotation' ? 1 : workers}`,
		'--login',
		`--blueprint=${blueprintPath}`,
		'--blueprint-may-read-adjacent-files',
		...layout.args,
	];
	const started = performance.now();
	const child = spawn(process.execPath, args, {
		cwd: runTmp,
		env: {
			...process.env,
			TMPDIR: runTmp,
			PLAYGROUND_NO_JSPI_RESPAWN: '1',
			BENCH_HIDE_JSPI: mode === 'asyncify' ? '1' : '0',
			BENCH_FORCE_GC: opts['force-gc'] ? '1' : '0',
		},
		stdio: ['ignore', 'pipe', 'pipe'],
	});
	children.add(child);
	child.on('exit', () => children.delete(child));
	const wasmModes = {};
	const linearMemory = {};
	const jsHeapMiB = {};
	let output = '';
	child.stderr.on('data', (chunk) => {
		for (const match of String(chunk).matchAll(
			/\[bench-wasm\] thread=\d+ mode=(\w+)/g
		)) {
			wasmModes[match[1]] = (wasmModes[match[1]] ?? 0) + 1;
		}
		for (const match of String(chunk).matchAll(
			/\[bench-mem\] thread=(\d+) bytes=(\d+) heap=(\d+)/g
		)) {
			linearMemory[match[1]] = Number(match[2]);
			jsHeapMiB[match[1]] = Number(match[3]);
		}
		output += String(chunk).replace(/\[bench-mem\][^\n]*\n/g, '');
	});
	const exited = new Promise((resolve) => child.on('exit', resolve));
	await new Promise((resolve, reject) => {
		const timeout = setTimeout(
			() => reject(new Error(`boot timeout\n${output.slice(-2000)}`)),
			300000
		);
		child.stdout.on('data', (chunk) => {
			output += chunk;
			if (output.includes('Ready!')) {
				clearTimeout(timeout);
				resolve();
			}
		});
		exited.then((code) =>
			reject(new Error(`exited ${code}\n${output.slice(-2000)}`))
		);
	});
	return {
		child,
		startupMs: performance.now() - started,
		wasmModes,
		linearMemory,
		jsHeapMiB,
		async stop() {
			child.kill('SIGTERM');
			const killer = setTimeout(() => child.kill('SIGKILL'), 15000);
			await exited;
			clearTimeout(killer);
			fs.rmSync(runTmp, { recursive: true, force: true });
		},
	};
}

class Client {
	constructor(origin) {
		this.origin = origin;
		this.cookies = new Map();
	}

	async request(url) {
		const started = performance.now();
		const response = await fetch(this.origin + url, {
			redirect: 'manual',
			headers: {
				cookie: [...this.cookies]
					.map(([k, v]) => `${k}=${v}`)
					.join('; '),
			},
		});
		const body = await response.text();
		const ms = performance.now() - started;
		for (const cookie of response.headers.getSetCookie()) {
			const [pair] = cookie.split(';');
			const [name, ...value] = pair.split('=');
			if (/Max-Age=0|expires=Thu, 01[- ]Jan[- ]1970/i.test(cookie)) {
				this.cookies.delete(name);
			} else {
				this.cookies.set(name, value.join('='));
			}
		}
		if (response.status >= 400) {
			throw new Error(
				`${url} -> ${response.status}: ${body.slice(0, 300)}`
			);
		}
		return {
			ms,
			status: response.status,
			location: response.headers.get('location'),
			pid: Number(response.headers.get('x-bench-pid')) || null,
			opcache: response.headers.get('x-bench-opcache'),
			body,
		};
	}

	/** Loads a page like a browser: follows redirects until the final page. */
	async view(url) {
		const chain = [];
		let next = url;
		while (next && chain.length < 10) {
			const response = await this.request(next);
			chain.push(strip(response));
			next =
				response.status >= 300 && response.status < 400
					? new URL(response.location, this.origin + url).pathname
					: null;
		}
		return { ms: chain.reduce((sum, r) => sum + r.ms, 0), chain };
	}

	async sequence(url, count) {
		const results = [];
		for (let i = 0; i < count; i++) {
			results.push(strip(await this.request(url)));
		}
		return results;
	}

	async concurrent(url, clients, total) {
		const latencies = [];
		let sent = 0;
		const started = performance.now();
		await Promise.all(
			Array.from({ length: clients }, async () => {
				while (sent < total) {
					sent++;
					latencies.push((await this.request(url)).ms);
				}
			})
		);
		return {
			clients,
			total,
			wallMs: performance.now() - started,
			latencies,
		};
	}

	async statuses(count) {
		const byPid = new Map();
		for (let i = 0; i < count; i++) {
			const status = JSON.parse(
				(await this.request('/bench-status.php')).body
			);
			byPid.set(status.pid, status);
		}
		return [...byPid.values()];
	}
}

function strip({ body, location, ...rest }) {
	return rest;
}

await main();
