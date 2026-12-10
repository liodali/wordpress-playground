// Verifies OPcache behavior in the Playground website: edits, PHP child
// processes, and concurrent requests that need a second PHP instance.
// Usage: node verify-web.mjs <siteDir> [versions] [modes]
import { chromium } from 'playwright';
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';

const here = path.dirname(new URL(import.meta.url).pathname);
const [
	site,
	versionList = '8.5,8.4,8.3,8.2,8.1,8.0,7.4,next',
	modeList = 'jspi,asyncify',
] = process.argv.slice(2);
const files = {
	'bench-status.php': 'status.php',
	'bench-edit.php': 'verify-edit.php',
	'bench-target-runner.php': 'verify-target-runner.php',
	'bench-spawn.php': 'verify-spawn.php',
	'bench-sleep.php': 'verify-sleep.php',
};
let port = 9900;

for (const php of versionList.split(',')) {
	for (const mode of modeList.split(',')) {
		const result = { php, mode };
		const server = spawn(
			process.execPath,
			[path.join(here, 'static-server.mjs'), site, String(port)],
			{
				env: {
					...process.env,
					BENCH_HIDE_JSPI: mode === 'asyncify' ? '1' : '0',
				},
				stdio: ['ignore', 'pipe', 'inherit'],
			}
		);
		const downloads = [];
		await new Promise((resolve) =>
			server.stdout.on('data', (chunk) => {
				for (const m of String(chunk).matchAll(
					/\[bench-wasm\] \S+ mode=(\w+)/g
				))
					downloads.push(m[1]);
				if (String(chunk).includes('listening')) resolve();
			})
		);
		const browser = await chromium.launch();
		try {
			const page = await browser.newPage();
			const blueprint = {
				preferredVersions: { php, wp: '7.2' },
				login: true,
				steps: Object.entries(files).map(([name, source]) => ({
					step: 'writeFile',
					path: `/wordpress/${name}`,
					data: fs.readFileSync(path.join(here, source), 'utf8'),
				})),
			};
			await page.goto(
				`http://127.0.0.1:${port}/#${encodeURIComponent(JSON.stringify(blueprint))}`
			);
			let frame;
			for (
				const deadline = Date.now() + 240000;
				!frame && Date.now() < deadline;
				await page.waitForTimeout(100)
			) {
				const candidate = page
					.frames()
					.find((f) => f.url().includes('/scope:'));
				if (
					await candidate
						?.evaluate(() => document.readyState === 'complete')
						.catch(() => false)
				)
					frame = candidate;
			}
			const url = frame.url();
			const base = url.slice(
				0,
				url.indexOf('/', url.indexOf('/scope:') + 1)
			);
			Object.assign(result, await frame.evaluate(checks, base));
		} catch (error) {
			result.error = String(error?.stack ?? error).slice(0, 1500);
		} finally {
			await browser.close();
			server.kill();
			port++;
		}
		result.downloads = downloads;
		console.log(JSON.stringify(result));
	}
}

async function checks(base) {
	const get = async (url) => {
		const response = await fetch(base + url, {
			cache: 'no-store',
			credentials: 'include',
		});
		const text = await response.text();
		try {
			return JSON.parse(text);
		} catch {
			return text.slice(0, 300);
		}
	};
	const out = { status: await get('/bench-status.php') };
	await get('/bench-edit.php?v=1&age=60');
	await get('/bench-target-runner.php');
	out.cachedBeforeEdit = await get('/bench-target-runner.php');
	await get('/bench-edit.php?v=2&age=30');
	out.afterEdit = await get('/bench-target-runner.php');
	out.afterEditAgain = await get('/bench-target-runner.php');
	// A failed child process must not hide the checks that follow it.
	out.spawn = await get('/bench-spawn.php').catch((error) => String(error));
	out.concurrent = await Promise.all(
		[1, 2, 3].map(() => get('/bench-sleep.php'))
	);
	out.statusAfter = await get('/bench-status.php');
	return out;
}
