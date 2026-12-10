// Benchmarks the Playground website in Chromium across frozen website builds.
//
// Usage:
//   node bench-web.mjs --out=web.jsonl --sites=baseline:<dir>,candidate:<dir> \
//     [--php=8.5,...,next] [--modes=jspi,asyncify] [--reps=3] \
//     [--scenario=main|rotation|<name>] [--samples=60] [--urls=/,/wp-admin/] \
//     [--plugin-zip=<zip>] [--rotation-requests=1000]
//
// Each site is a built website directory. The Asyncify mode serves every
// script with JSPI hidden, and the static server logs which PHP build the
// browser downloaded. Runs alternate the site order on every repetition.
import { chromium } from 'playwright';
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
		sites: { type: 'string' },
		php: { type: 'string', default: '8.5,8.4,8.3,8.2,8.1,8.0,7.4,next' },
		modes: { type: 'string', default: 'jspi,asyncify' },
		reps: { type: 'string', default: '3' },
		scenario: { type: 'string', default: 'main' },
		samples: { type: 'string', default: '60' },
		wp: { type: 'string', default: '7.2' },
		'rotation-requests': { type: 'string', default: '1000' },
		urls: { type: 'string', default: '/,/wp-admin/' },
		'plugin-zip': { type: 'string' },
	},
});
const sites = opts.sites.split(',').map((pair) => {
	const [name, dir] = pair.split(':');
	return { name, dir: path.resolve(dir) };
});
const samples = Number(opts.samples);
const blueprint = {
	preferredVersions: { wp: opts.wp },
	login: true,
	steps: [
		// The static server serves --plugin-zip at /bench-plugin.zip.
		...(opts['plugin-zip']
			? [
					{
						step: 'installPlugin',
						pluginData: {
							resource: 'url',
							url: '/bench-plugin.zip',
						},
					},
				]
			: []),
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
};

async function main() {
	keepAwake();
	let port = 9800;
	for (let rep = 1; rep <= Number(opts.reps); rep++) {
		for (const php of opts.php.split(',')) {
			for (const mode of opts.modes.split(',')) {
				const order = rep % 2 ? sites : [...sites].reverse();
				for (const site of order) {
					const run = {
						scenario: opts.scenario,
						variant: site.name,
						php,
						mode,
						rep,
						startedAt: new Date().toISOString(),
						loadavg: os.loadavg(),
					};
					const started = Date.now();
					try {
						Object.assign(
							run,
							await benchmarkRun(site, php, mode, port++)
						);
					} catch (error) {
						run.error = String(error?.stack ?? error);
					}
					fs.appendFileSync(opts.out, JSON.stringify(run) + '\n');
					console.log(
						`${new Date().toISOString()} web ${opts.scenario} rep${rep} ${php} ${mode} ${site.name}: ` +
							(run.error
								? `ERROR ${run.error.split('\n')[0]}`
								: `ok in ${Date.now() - started}ms`)
					);
				}
			}
		}
	}
}

async function benchmarkRun(site, php, mode, port) {
	const server = await startServer(site.dir, port, mode);
	const browser = await chromium.launch();
	const readMemory = await memoryReader(browser);
	try {
		const context = await browser.newContext();
		const page = await context.newPage();
		const errors = [];
		page.on('pageerror', (error) => errors.push(String(error)));
		const started = performance.now();
		const runBlueprint = JSON.parse(
			JSON.stringify({
				...blueprint,
				preferredVersions: { ...blueprint.preferredVersions, php },
			}).replace(
				'"/bench-plugin.zip"',
				`"http://127.0.0.1:${port}/bench-plugin.zip"`
			)
		);
		await page.goto(
			`http://127.0.0.1:${port}/#${encodeURIComponent(JSON.stringify(runBlueprint))}`
		);
		const frame = await waitForWordPress(page);
		const result = {
			bootMs: performance.now() - started,
			landing: new URL(frame.url()).pathname,
		};
		const base = frame
			.url()
			.slice(
				0,
				frame.url().indexOf('/', frame.url().indexOf('/scope:') + 1)
			);
		const measured = await frame.evaluate(measureInPage, {
			base,
			scenario: opts.scenario,
			samples,
			rotationRequests: Number(opts['rotation-requests']),
			urls: opts.urls.split(','),
		});
		Object.assign(result, measured);
		await page.waitForTimeout(1000);
		result.memoryIdle = await readMemory();
		result.wasmDownloads = server.wasmDownloads;
		result.pageErrors = errors;
		return result;
	} finally {
		await browser.close();
		server.stop();
	}
}

/**
 * Runs inside the WordPress frame. Every fetch goes through the service
 * worker to the PHP worker, as WordPress page requests do.
 */
async function measureInPage({
	base,
	scenario,
	samples,
	rotationRequests,
	urls,
}) {
	async function request(url) {
		const started = performance.now();
		const response = await fetch(base + url, {
			credentials: 'include',
			cache: 'no-store',
		});
		const body = await response.text();
		const ms = performance.now() - started;
		if (response.status >= 400) {
			throw new Error(
				`${url} -> ${response.status}: ${body.slice(0, 300)}`
			);
		}
		return {
			ms,
			status: response.status,
			pid: Number(response.headers.get('x-bench-pid')) || null,
			opcache: response.headers.get('x-bench-opcache'),
			body,
		};
	}
	const strip = ({ body, ...rest }) => rest;
	async function sequence(url, count) {
		const results = [];
		for (let i = 0; i < count; i++) {
			results.push(strip(await request(url)));
		}
		return results;
	}
	async function concurrent(url, clients, total) {
		const latencies = [];
		const pids = {};
		let sent = 0;
		const started = performance.now();
		await Promise.all(
			Array.from({ length: clients }, async () => {
				while (sent < total) {
					sent++;
					const response = await request(url);
					latencies.push(response.ms);
					pids[response.pid] = (pids[response.pid] ?? 0) + 1;
				}
			})
		);
		return {
			clients,
			total,
			wallMs: performance.now() - started,
			latencies,
			pids,
		};
	}
	async function statuses(count) {
		const byPid = {};
		for (let i = 0; i < count; i++) {
			const status = JSON.parse(
				(await request('/bench-status.php')).body
			);
			byPid[status.pid] = status;
		}
		return Object.values(byPid);
	}

	if (scenario === 'rotation') {
		return {
			sequence: await sequence('/', rotationRequests),
			status: await statuses(4),
		};
	}
	const result = {
		cold: {
			'/': await sequence('/', 3),
			'/wp-admin/': await sequence('/wp-admin/', 3),
		},
	};
	result.warm = {};
	for (const url of urls) {
		await sequence(url, 10);
		result.warm[url] = await sequence(url, samples);
	}
	result.concurrent = await concurrent('/', 4, 120);
	result.status = await statuses(6);
	return result;
}

async function waitForWordPress(page) {
	const deadline = Date.now() + 240000;
	while (Date.now() < deadline) {
		const frame = page.frames().find((f) => f.url().includes('/scope:'));
		const ready = await frame
			?.evaluate(
				() =>
					document.readyState === 'complete' &&
					document.body?.children.length > 0
			)
			.catch(() => false);
		if (ready) {
			return frame;
		}
		await page.waitForTimeout(100);
	}
	throw new Error('WordPress did not load');
}

async function startServer(dir, port, mode) {
	const child = spawn(
		process.execPath,
		[path.join(here, 'static-server.mjs'), dir, String(port)],
		{
			env: {
				...process.env,
				BENCH_HIDE_JSPI: mode === 'asyncify' ? '1' : '0',
				BENCH_PLUGIN_ZIP: opts['plugin-zip']
					? path.resolve(opts['plugin-zip'])
					: '',
			},
			stdio: ['ignore', 'pipe', 'inherit'],
		}
	);
	const wasmDownloads = [];
	await new Promise((resolve) => {
		child.stdout.on('data', (chunk) => {
			for (const line of String(chunk).split('\n')) {
				const match = line.match(/\[bench-wasm\] (\S+) mode=(\w+)/);
				if (match) {
					wasmDownloads.push({ path: match[1], mode: match[2] });
				}
				if (line.startsWith('listening')) {
					resolve();
				}
			}
		});
	});
	return { wasmDownloads, stop: () => child.kill() };
}

/** Reads RSS and physical footprint (with its lifetime peak) of every Chromium process. */
async function memoryReader(browser) {
	const cdp = await browser.newBrowserCDPSession();
	const now = async () => {
		const { processInfo } = await cdp.send('SystemInfo.getProcessInfo');
		const byType = {};
		const footprint = {};
		let totalKb = 0;
		let footprintTotalKb = 0;
		let footprintPeakKb = 0;
		for (const { id, type } of processInfo) {
			const kb = rssKb(id) ?? 0;
			const fp = footprintKb(id);
			footprint[type] = (footprint[type] ?? 0) + (fp?.kb ?? 0);
			footprintTotalKb += fp?.kb ?? 0;
			footprintPeakKb += fp?.peakKb ?? 0;
			byType[type] = (byType[type] ?? 0) + kb;
			totalKb += kb;
		}
		return {
			totalKb,
			byType,
			footprintTotalKb,
			footprintPeakKb,
			footprint,
		};
	};
	return now;
}

await main();
