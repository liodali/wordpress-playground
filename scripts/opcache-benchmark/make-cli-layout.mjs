// Freezes the built CLI and its workspace packages into a self-contained layout.
// Usage: node make-cli-layout.mjs <repoRoot> <outDir>
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';

const [repo, out] = process.argv.slice(2).map((p) => path.resolve(p));
const dist = path.join(repo, 'dist/packages');
const keep = [
	'php-wasm',
	'playground/cli',
	'playground/blueprints',
	'playground/common',
	'playground/storage',
	'playground/tools',
	'playground/wordpress',
	'playground/components',
];
fs.mkdirSync(path.join(out, 'packages/playground'), { recursive: true });
for (const rel of keep) {
	const src = path.join(dist, rel);
	if (!fs.existsSync(src)) continue;
	// APFS clone: no extra disk until files diverge.
	execFileSync('cp', ['-Rc', src, path.join(out, 'packages', rel)]);
}
const nm = path.join(out, 'node_modules');
fs.mkdirSync(nm, { recursive: true });
for (const pj of findPackageJsons(path.join(out, 'packages'))) {
	const { name } = JSON.parse(fs.readFileSync(pj, 'utf8'));
	if (!name?.startsWith('@php-wasm/') && !name?.startsWith('@wp-playground/'))
		continue;
	const link = path.join(nm, name);
	fs.mkdirSync(path.dirname(link), { recursive: true });
	fs.symlinkSync(path.dirname(pj), link);
}
for (const entry of fs.readdirSync(path.join(repo, 'node_modules'))) {
	if (entry === '@php-wasm' || entry === '@wp-playground' || entry === '.bin')
		continue;
	const target = path.join(repo, 'node_modules', entry);
	if (entry.startsWith('@')) {
		fs.mkdirSync(path.join(nm, entry), { recursive: true });
		for (const sub of fs.readdirSync(target)) {
			fs.symlinkSync(path.join(target, sub), path.join(nm, entry, sub));
		}
	} else {
		fs.symlinkSync(target, path.join(nm, entry));
	}
}
console.log('layout ready', out);

function* findPackageJsons(dir, depth = 0) {
	for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
		if (!e.isDirectory() || e.name === 'node_modules') continue;
		const p = path.join(dir, e.name);
		if (fs.existsSync(path.join(p, 'package.json')))
			yield path.join(p, 'package.json');
		if (depth < 3) yield* findPackageJsons(p, depth + 1);
	}
}
