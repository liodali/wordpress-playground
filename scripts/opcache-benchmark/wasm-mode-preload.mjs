// Preloaded into the CLI process and its worker threads with --import.
// Hides JSPI when BENCH_HIDE_JSPI=1 and reports the async mode of every PHP
// module the thread instantiates, so runs prove which build actually ran.
// It also reports the linear memory size of the thread's current PHP runtime
// and the thread's JavaScript heap. BENCH_FORCE_GC=1 (with --expose-gc)
// collects garbage every second, so memory snapshots exclude dead objects.
import v8 from 'v8';
import { threadId } from 'worker_threads';

if (process.env.BENCH_HIDE_JSPI === '1') {
	delete WebAssembly.Suspending;
}
if (process.env.BENCH_FORCE_GC === '1' && typeof gc === 'function') {
	setInterval(() => gc(), 1000).unref();
}
let currentMemory;
let reported = '';
setInterval(() => {
	const bytes = currentMemory?.buffer.byteLength ?? 0;
	const heap = v8.getHeapStatistics().used_heap_size;
	// Report only changes, with the heap in MiB, to keep the output small.
	const line = `bytes=${bytes} heap=${Math.round(heap / 1048576)}`;
	if (line !== reported) {
		reported = line;
		process.stderr.write(`[bench-mem] thread=${threadId} ${line}\n`);
	}
}, 500).unref();

for (const name of ['instantiate', 'instantiateStreaming']) {
	const original = WebAssembly[name];
	WebAssembly[name] = async function (...args) {
		const result = await original.apply(this, args);
		const module =
			result.module ??
			(args[0] instanceof WebAssembly.Module ? args[0] : null);
		if (module) {
			const exports = WebAssembly.Module.exports(module).map(
				(e) => e.name
			);
			if (
				exports.includes('wasm_sapi_handle_request') ||
				exports.includes('php_wasm_init')
			) {
				const mode = exports.includes('asyncify_start_unwind')
					? 'asyncify'
					: 'jspi';
				process.stderr.write(
					`[bench-wasm] thread=${threadId} mode=${mode}\n`
				);
				const instance = result.instance ?? result;
				currentMemory =
					args[1]?.env?.memory ?? instance.exports?.memory;
			}
		}
		return result;
	};
}
