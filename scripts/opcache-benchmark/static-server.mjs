// Serves a built website directory for benchmarks.
// Usage: node static-server.mjs <dir> <port>
// BENCH_HIDE_JSPI=1 hides JSPI from every script, so the browser loads the
// Asyncify builds. Each PHP .wasm download is logged with its async mode.
// BENCH_PLUGIN_ZIP names a file to serve at /bench-plugin.zip.
import http from 'http';
import fs from 'fs';
import path from 'path';

const [rootArg, port] = process.argv.slice(2);
const root = path.resolve(rootArg);
const hideJspi = process.env.BENCH_HIDE_JSPI === '1';
const prefix = Buffer.from('delete globalThis.WebAssembly?.Suspending;\n');
const types = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript',
	'.mjs': 'text/javascript',
	'.css': 'text/css',
	'.json': 'application/json',
	'.wasm': 'application/wasm',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
	'.ico': 'image/x-icon',
	'.txt': 'text/plain',
	'.woff2': 'font/woff2',
};
const wasmModes = new Map();

http.createServer((req, res) => {
	const url = new URL(req.url, 'http://x');
	let file = path.join(root, decodeURIComponent(url.pathname));
	if (url.pathname === '/bench-plugin.zip' && process.env.BENCH_PLUGIN_ZIP) {
		file = process.env.BENCH_PLUGIN_ZIP;
	} else if (!file.startsWith(root)) {
		res.writeHead(403).end();
		return;
	}
	if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
		file = path.join(file, 'index.html');
	}
	if (!fs.existsSync(file)) {
		res.writeHead(404).end();
		return;
	}
	const ext = path.extname(file);
	if (ext === '.wasm' && /php_\d_\d/.test(file)) {
		console.log(`[bench-wasm] ${url.pathname} mode=${wasmMode(file)}`);
	}
	let body = fs.readFileSync(file);
	if (hideJspi && (ext === '.js' || ext === '.mjs')) {
		body = Buffer.concat([prefix, body]);
	}
	res.writeHead(200, {
		'Content-Type': types[ext] ?? 'application/octet-stream',
		'Content-Length': body.length,
	});
	res.end(body);
}).listen(Number(port), '127.0.0.1', () => console.log(`listening ${port}`));

function wasmMode(file) {
	if (!wasmModes.has(file)) {
		const module = new WebAssembly.Module(fs.readFileSync(file));
		const exports = WebAssembly.Module.exports(module).map((e) => e.name);
		wasmModes.set(
			file,
			exports.includes('asyncify_start_unwind') ? 'asyncify' : 'jspi'
		);
	}
	return wasmModes.get(file);
}
