// macOS helpers for the benchmark runners.
import { execFileSync, spawn } from 'child_process';

/**
 * Keeps macOS in full wake for as long as this process runs.
 *
 * `caffeinate -i` alone does not help once the Mac has slept: in dark wake,
 * CPU work runs much slower and maintenance sleep still happens. Declaring
 * user activity brings the Mac to full wake (it briefly turns the display on,
 * the lock screen stays locked), and preventing system sleep keeps it there.
 */
export function keepAwake() {
	const run = (args) =>
		spawn('caffeinate', args, { stdio: 'ignore' })
			.on('error', () => {})
			.unref();
	run(['-u', '-t', '5']);
	run(['-i', '-s', '-w', String(process.pid)]);
}

/** Resident memory of a process in KiB. */
export function rssKb(pid) {
	try {
		return Number(
			execFileSync('ps', ['-o', 'rss=', '-p', String(pid)])
				.toString()
				.trim()
		);
	} catch {
		return null;
	}
}

/**
 * Physical footprint of a process in KiB: dirty plus compressed memory, the
 * figure Activity Monitor shows, and its lifetime peak. RSS leaves out
 * compressed pages.
 */
export function footprintKb(pid) {
	try {
		const out = execFileSync('footprint', ['-p', String(pid)]).toString();
		const parse = (key) => {
			const match = out.match(
				new RegExp(key + ':\\s+([\\d.]+)\\s+(KB|MB|GB)')
			);
			return match
				? Number(match[1]) * { KB: 1, MB: 1024, GB: 1048576 }[match[2]]
				: null;
		};
		return {
			kb: parse('phys_footprint'),
			peakKb: parse('phys_footprint_peak'),
		};
	} catch {
		return null;
	}
}
