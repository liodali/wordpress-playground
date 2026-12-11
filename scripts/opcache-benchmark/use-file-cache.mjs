// Switches a frozen CLI layout of the memory-only build back to trunk's
// OPcache file cache, so both caches run on the same build output.
// Usage: node use-file-cache.mjs <layoutDir>
import fs from 'fs';
import path from 'path';

const FOLDER = '/internal/shared/opcache';
const MKDIR = `this.fileExists("${FOLDER}")||this.mkdir("${FOLDER}");`;
const dir = path.join(process.argv[2], 'packages/php-wasm/universal');

for (const file of ['index.js', 'index.cjs']) {
	const target = path.join(dir, file);
	const source = fs.readFileSync(target, 'utf8');
	if (source.includes(MKDIR)) {
		throw new Error(`${target} already uses the file cache`);
	}
	// Trunk 9c64073 sets these three entries and creates the folder before
	// it writes php.ini.
	const patched = source
		.replace(
			/(\s*)(?:\/\/ Check timestamps[^\n]*\n\s*)?"opcache\.revalidate_freq = 0"/,
			[
				`"opcache.file_cache = ${FOLDER}"`,
				'"opcache.file_cache_only = 1"',
				'"opcache.file_cache_consistency_checks = 1"',
			]
				.map((entry) => '$1' + entry)
				.join(',')
		)
		.replace(/this\.writeFile\(\s*PHP_INI_PATH,/, MKDIR + '$&');
	if (patched.includes('revalidate_freq') || !patched.includes(MKDIR)) {
		throw new Error(`Unexpected OPcache setup in ${target}`);
	}
	fs.writeFileSync(target, patched);
}
console.log('file cache enabled in', dir);
