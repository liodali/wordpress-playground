// Measures PHP runtime startup in Node.js: creating a runtime and running its
// first script, which starts OPcache, and the linear memory the runtime uses.
//
// Usage: node bench-runtime.mjs --out=runtime.jsonl \
//   --layouts=baseline:<dir>,candidate:<dir> [--php=...] [--modes=...] [--iterations=10]
import fs from 'fs';
import path from 'path';
import { parseArgs } from 'util';

const { values: opts } = parseArgs({
	options: {
		out: { type: 'string' },
		layouts: { type: 'string' },
		php: { type: 'string', default: '8.5,8.4,8.3,8.2,8.1,8.0,7.4' },
		modes: { type: 'string', default: 'jspi,asyncify' },
		iterations: { type: 'string', default: '10' },
	},
});
const layouts = await Promise.all(
	opts.layouts.split(',').map(async (pair) => {
		const [name, dir] = pair.split(':');
		const nm = path.resolve(dir, 'node_modules');
		return {
			name,
			node: await import(path.join(nm, '@php-wasm/node/index.js')),
			universal: await import(
				path.join(nm, '@php-wasm/universal/index.js')
			),
		};
	})
);
let processId = 1;

for (let i = 1; i <= Number(opts.iterations); i++) {
	for (const php of opts.php.split(',')) {
		for (const mode of opts.modes.split(',')) {
			for (const layout of i % 2 ? layouts : [...layouts].reverse()) {
				const run = {
					scenario: 'runtime',
					variant: layout.name,
					php,
					mode,
					rep: i,
				};
				try {
					Object.assign(run, await measure(layout, php, mode));
				} catch (error) {
					run.error = String(error?.stack ?? error).slice(0, 1500);
				}
				fs.appendFileSync(opts.out, JSON.stringify(run) + '\n');
			}
		}
	}
	console.log(`iteration ${i} done`);
}
process.exit(0);

async function measure(layout, version, mode) {
	const { PHP, __private__dont__use } = layout.universal;
	const descriptor = Object.getOwnPropertyDescriptor(
		WebAssembly,
		'Suspending'
	);
	const started = performance.now();
	if (mode === 'asyncify') delete WebAssembly.Suspending;
	let runtime;
	try {
		runtime = await layout.node.loadNodeRuntime(version, {
			emscriptenOptions: { processId: processId++ },
		});
	} finally {
		if (descriptor)
			Object.defineProperty(WebAssembly, 'Suspending', descriptor);
	}
	const php = new PHP(runtime);
	await php.setSapiName('cli');
	const loadedMs = performance.now() - started;
	await php.run({ code: '<?php echo 1;' });
	const firstRunMs = performance.now() - started - loadedMs;
	const loadedMode = php[__private__dont__use].phpWasmAsyncMode;
	const heapMiB = php[__private__dont__use].HEAPU8.length / 1048576;
	php[Symbol.dispose]();
	return {
		loadedMs,
		firstRunMs,
		totalMs: loadedMs + firstRunMs,
		heapMiB,
		loadedMode,
	};
}
