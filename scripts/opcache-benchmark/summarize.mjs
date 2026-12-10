// Summarizes benchmark JSONL files into a compact Markdown report.
//
// Usage: node summarize.mjs <results.jsonl>... > summary.md
//
// Per run, each sampled phase is reduced to its median. A configuration's
// value is the median of those run medians, with the min–max of the run
// medians as its spread. Latency percentiles pool all samples of a
// configuration. Δ compares each variant with the baseline of the same
// configuration.
import fs from 'fs';

const runs = process.argv
	.slice(2)
	.flatMap((file) => fs.readFileSync(file, 'utf8').trim().split('\n'))
	.filter(Boolean)
	.map((line) => JSON.parse(line));

const failed = runs.filter((run) => run.error);
const ok = runs.filter((run) => !run.error);
const out = [];
const log = (line = '') => out.push(line);

const scenarios = [...new Set(ok.map((run) => run.scenario))].filter(
	(s) => s !== 'runtime'
);
for (const scenario of scenarios) {
	for (const kind of ['cli', 'web']) {
		const group = ok.filter(
			(run) => run.scenario === scenario && kindOf(run) === kind
		);
		if (group.length) {
			(scenario === 'rotation' ? reportRotation : reportMain)(
				kind,
				group,
				scenario
			);
		}
	}
}
const runtimeRuns = ok.filter((run) => run.scenario === 'runtime');
if (runtimeRuns.length) {
	log('## PHP runtime startup in Node.js');
	log();
	log(
		'A fresh runtime per sample: load the runtime, then run `<?php echo 1;`, which starts OPcache.'
	);
	log();
	for (const [title, pick] of [
		['Load runtime (ms)', (r) => r.loadedMs],
		['First script, including OPcache startup (ms)', (r) => r.firstRunMs],
		['Linear memory after the first script (MiB)', (r) => r.heapMiB],
	]) {
		table(title, runtimeRuns, pick);
	}
}
reportVerification();
if (failed.length) {
	log('## Failed runs');
	log();
	for (const run of failed) {
		log(
			`- ${kindOf(run)} ${run.scenario} ${run.php} ${run.mode} ${run.variant} rep ${run.rep}: ${run.error.split('\n')[0]}`
		);
	}
	log();
}
console.log(out.join('\n'));

function reportMain(kind, group, scenario) {
	const metrics = [
		[
			kind === 'cli'
				? 'Startup to ready (ms)'
				: 'Boot to WordPress loaded (ms)',
			(r) => (kind === 'cli' ? r.startupMs : r.bootMs),
		],
		...(kind === 'cli'
			? [
					['First page view (ms)', (r) => r.firstView.ms],
					[
						'First request per worker (ms)',
						(r) => median(firstPerWorker(r.cold)),
					],
				]
			: [
					['First `/` after boot (ms)', (r) => r.cold['/'][0].ms],
					[
						'First `/wp-admin/` after boot (ms)',
						(r) => r.cold['/wp-admin/'][0].ms,
					],
				]),
		...warmUrls(group).map((url) => [
			`Warm \`${url}\` median (ms)`,
			(r) => median((r.warm[url] ?? []).map((s) => s.ms)),
		]),
		[
			`Concurrent \`/\` throughput (req/s)`,
			(r) => (r.concurrent.total / r.concurrent.wallMs) * 1000,
		],
		[
			'Concurrent `/` median latency (ms)',
			(r) => median(r.concurrent.latencies),
		],
		...(kind === 'cli'
			? [
					[
						'PHP linear memory per worker after load (MiB)',
						(r) => median(r.linearMemoryBytes) / 1048576,
					],
					[
						'PHP linear memory, all workers (MiB)',
						(r) =>
							r.linearMemoryBytes.reduce((a, b) => a + b, 0) /
							1048576,
					],
					[
						'JavaScript heap in use, all threads (MiB)',
						(r) => r.jsHeapMiB.reduce((a, b) => a + b, 0),
					],
					[
						'Process physical footprint after load (MiB)',
						(r) => r.footprint.kb / 1024,
					],
					[
						'Process physical footprint peak (MiB)',
						(r) => r.footprint.peakKb / 1024,
					],
					['Process RSS after load (MiB)', (r) => r.rssIdleKb / 1024],
				]
			: [
					[
						'Chromium physical footprint after load (MiB)',
						(r) => r.memoryIdle.footprintTotalKb / 1024,
					],
					[
						'Chromium renderer physical footprint after load (MiB)',
						(r) => (r.memoryIdle.footprint.renderer ?? 0) / 1024,
					],
					[
						'Chromium physical footprint peak, summed per process (MiB)',
						(r) => r.memoryIdle.footprintPeakKb / 1024,
					],
					[
						'Chromium RSS after load (MiB)',
						(r) => r.memoryIdle.totalKb / 1024,
					],
				]),
	];
	log(
		`## ${kind === 'cli' ? 'Playground CLI server' : 'Playground website (Chromium)'}: ${scenario} scenario`
	);
	log();
	for (const [title, pick] of metrics) {
		table(title, group, pick);
	}
	log(`### Warm latency distribution, pooled samples (ms)`);
	log();
	const names = variants(group);
	log(
		`| PHP | mode | URL | ${names.map((v) => `${v} p50 / p90 / p99 / max`).join(' | ')} |`
	);
	log(`|---|---|---|${names.map(() => '---|').join('')}`);
	for (const [php, mode] of configs(group)) {
		for (const url of warmUrls(group)) {
			const cells = names.map((variant) => {
				const samples = group
					.filter(
						(r) =>
							r.php === php &&
							r.mode === mode &&
							r.variant === variant
					)
					.flatMap((r) => (r.warm[url] ?? []).map((s) => s.ms));
				return samples.length
					? [50, 90, 99, 100]
							.map((p) => fmt(percentile(samples, p)))
							.join(' / ')
					: '–';
			});
			log(`| ${php} | ${mode} | \`${url}\` | ${cells.join(' | ')} |`);
		}
	}
	log();
}

function reportRotation(kind, group) {
	log(
		`## ${kind === 'cli' ? 'Playground CLI server (1 worker)' : 'Playground website (Chromium)'}: rotation scenario`
	);
	log();
	log(
		'A PHP instance rotates to a new runtime after 400 requests. The rotation request creates'
	);
	log(
		'the runtime before it runs; with an in-memory cache, the new runtime also compiles every'
	);
	log(
		'script again. Request positions come from the OPcache start time header.'
	);
	log();
	log(
		'| PHP | mode | variant | runs | steady median (ms) | rotation requests (ms) | next 10 median (ms) | footprint (MiB) |'
	);
	log('|---|---|---|---|---|---|---|---|');
	for (const [php, mode] of configs(group)) {
		const indexes = rotationIndexes(group, php, mode);
		for (const variant of variants(group)) {
			const runsOf = group.filter(
				(r) => r.php === php && r.mode === mode && r.variant === variant
			);
			if (!runsOf.length) continue;
			const steady = [];
			const rotation = [];
			const after = [];
			for (const run of runsOf) {
				const ms = run.sequence.map((s) => s.ms);
				const base = median(ms);
				for (const index of indexes) {
					rotation.push(ms[index]);
					after.push(...ms.slice(index + 1, index + 11));
				}
				steady.push(base);
			}
			const rss = runsOf.map(
				(r) =>
					(kind === 'cli'
						? r.footprint.kb
						: r.memoryIdle.footprintTotalKb) / 1024
			);
			log(
				`| ${php} | ${mode} | ${variant} | ${runsOf.length} | ${fmt(median(steady))} | ${rotation.map(fmt).join(', ') || '–'} | ${fmt(median(after))} | ${fmt(median(rss))} |`
			);
		}
	}
	log();
}

/**
 * Rotation requests of a configuration. With an in-memory cache, the OPcache
 * start time in the response header changes with each new runtime. Every
 * variant boots and counts requests the same way, so a file-cache run rotates
 * at the same positions.
 */
function rotationIndexes(group, php, mode) {
	for (const run of group.filter((r) => r.php === php && r.mode === mode)) {
		const starts = run.sequence.map((s) => s.opcache?.split(',')[0]);
		if (starts.every(Boolean)) {
			return starts.flatMap((start, i) =>
				i > 0 && start !== starts[i - 1] ? [i] : []
			);
		}
	}
	return [];
}

function reportVerification() {
	log('## Cache verification');
	log();
	log(
		'| platform | variant | runs | modes loaded | SHM cache on | file cache entries | cached scripts / worker | hits / worker | used SHM (MiB) | OOM or hash restarts | cache full |'
	);
	log('|---|---|---|---|---|---|---|---|---|---|---|');
	for (const kind of ['cli', 'web']) {
		for (const variant of variants(ok)) {
			const group = ok.filter(
				(r) =>
					r.scenario !== 'runtime' &&
					kindOf(r) === kind &&
					r.variant === variant
			);
			if (!group.length) continue;
			const statuses = group.flatMap((r) => r.status ?? []);
			const modes = {};
			for (const run of group) {
				const loaded =
					kind === 'cli'
						? Object.keys(run.wasmModes ?? {})
						: (run.wasmDownloads ?? []).map((d) => d.mode);
				const label = `${run.mode}→${[...new Set(loaded)].join('+') || 'none'}`;
				modes[label] = (modes[label] ?? 0) + 1;
			}
			const values = (key) =>
				statuses
					.map((s) => s[key])
					.filter((v) => v !== null && v !== undefined);
			const range = (list) =>
				list.length
					? `${fmt(Math.min(...list))}–${fmt(Math.max(...list))}`
					: '–';
			log(
				`| ${kind} | ${variant} | ${group.length} | ${Object.entries(
					modes
				)
					.map(([k, v]) => `${k} ×${v}`)
					.join(', ')} | ` +
					`${statuses.filter((s) => s.shm_enabled).length}/${statuses.length} | ${range(values('file_cache_entries'))} | ` +
					`${range(values('cached_scripts'))} | ${range(values('hits'))} | ${range(values('used_memory').map((v) => v / 1048576))} | ` +
					`${values('oom_restarts').reduce((a, b) => a + b, 0) + values('hash_restarts').reduce((a, b) => a + b, 0)} | ${statuses.filter((s) => s.cache_full).length} |`
			);
		}
	}
	log();
}

/** Logs a titled table of one metric, unless no run recorded the metric. */
function table(title, group, pick) {
	const names = variants(group);
	const others = names.slice(1);
	const rows = configs(group).map(([php, mode]) => [
		php,
		mode,
		names.map((variant) =>
			group
				.filter(
					(r) =>
						r.php === php &&
						r.mode === mode &&
						r.variant === variant
				)
				.map((r) => {
					try {
						return pick(r);
					} catch {
						// Runs from older runner versions may lack a metric.
						return NaN;
					}
				})
				.filter(Number.isFinite)
		),
	]);
	if (rows.every(([, , values]) => values.every((v) => !v.length))) {
		return;
	}
	log(`### ${title}`);
	log();
	log(
		`| PHP | mode | ${names.map((v) => `${v} median [min–max]`).join(' | ')} | ` +
			`${others.map((v) => `Δ ${v}`).join(' | ')} | runs |`
	);
	log(
		`|---|---|${names.map(() => '---|').join('')}${others.map(() => '---|').join('')}---|`
	);
	for (const [php, mode, values] of rows) {
		const [base] = values;
		const deltas = values
			.slice(1)
			.map((v) =>
				base.length && v.length
					? `${(((median(v) - median(base)) / median(base)) * 100).toFixed(1)}%`
					: '–'
			);
		log(
			`| ${php} | ${mode} | ${values.map(cell).join(' | ')} | ${deltas.join(' | ')} | ${values.map((v) => v.length).join('/')} |`
		);
	}
	log();
}

/** Variant names in the group, baseline first. */
function variants(group) {
	return [...new Set(group.map((r) => r.variant))].sort((a, b) =>
		a === 'baseline' ? -1 : b === 'baseline' ? 1 : a.localeCompare(b)
	);
}

function configs(group) {
	const seen = new Map();
	for (const run of group) {
		seen.set(`${run.php}|${run.mode}`, [run.php, run.mode]);
	}
	const order = ['8.5', '8.4', '8.3', '8.2', '8.1', '8.0', '7.4', 'next'];
	return [...seen.values()].sort(
		(x, y) =>
			order.indexOf(x[0]) - order.indexOf(y[0]) ||
			x[1].localeCompare(y[1])
	);
}

function warmUrls(group) {
	return [...new Set(group.flatMap((r) => Object.keys(r.warm ?? {})))];
}

function firstPerWorker(sequence) {
	const seen = new Set();
	return sequence
		.filter((s) => !seen.has(s.pid) && seen.add(s.pid))
		.map((s) => s.ms);
}

function kindOf(run) {
	return 'bootMs' in run || 'landing' in run
		? 'web'
		: run.workers !== undefined
			? 'cli'
			: 'web';
}

function cell(values) {
	return values.length
		? `${fmt(median(values))} [${fmt(Math.min(...values))}–${fmt(Math.max(...values))}]`
		: '–';
}

function median(values) {
	return percentile(values, 50);
}

function percentile(values, p) {
	if (!values.length) return NaN;
	const sorted = [...values].sort((a, b) => a - b);
	const index = (p / 100) * (sorted.length - 1);
	const low = Math.floor(index);
	return (
		sorted[low] + (sorted[Math.ceil(index)] - sorted[low]) * (index - low)
	);
}

function fmt(value) {
	if (!Number.isFinite(value)) return '–';
	return value >= 100 ? value.toFixed(0) : value.toFixed(1);
}
