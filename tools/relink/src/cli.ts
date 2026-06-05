#!/usr/bin/env -S npx tsx
/**
 * relink — re-link grayed-out (unavailable) tracks in Spotify playlists.
 *
 * Default behaviour is a non-destructive dry run: it prints what it would do and
 * writes a timestamped JSON report, but changes nothing on Spotify. Pass
 * --apply to write. By default a new "<name> (fixed)" playlist is created;
 * --in-place edits the original instead.
 *
 * Usage:
 *   npm run relink -- --all
 *   npm run relink -- --playlist <id|url> [--playlist <id|url> ...]
 *   npm run relink -- --all --apply
 *   npm run relink -- --playlist <id> --apply --in-place
 *   npm run relink -- --playlist <id> --apply --approve spotify:track:XXXX,spotify:track:YYYY
 *
 * Flags:
 *   --all              Process every playlist you own.
 *   --playlist <ref>   Process a specific playlist (id or open.spotify.com URL).
 *   --apply            Actually write changes (otherwise dry run).
 *   --in-place         Replace the original playlist instead of creating a copy.
 *   --include-review   Also apply ⚠️ review-bucket matches (use with care).
 *   --approve <uris>   Comma-separated replacement URIs to approve individually.
 *   --market <CC>      Override market (defaults to your account country).
 *   --help             Show this help.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { argv } from 'node:process';
import { fileURLToPath } from 'node:url';
import { createTokenProvider } from './auth.ts';
import { SpotifyClient } from './client.ts';
import { loadConfig, REPORTS_DIR } from './env.ts';
import { buildPlaylistPlan, type PlaylistPlan, type RelinkEvent } from './relink.ts';
import { bucketRelinks, renderPlanText, toReportJson } from './report.ts';
import {
	applyAsNewPlaylist,
	applyInPlace,
	droppedLocalCount,
	selectedCount,
	type SelectOptions,
} from './apply.ts';

interface CliArgs {
	all: boolean;
	playlists: string[];
	apply: boolean;
	inPlace: boolean;
	includeReview: boolean;
	/** Attempt to replace local files too (on by default; --exclude-local opts out). */
	includeLocal: boolean;
	approvedUris: Set<string>;
	market?: string;
	help: boolean;
}

/** Extract a playlist ID from a raw id, URI, or open.spotify.com URL. */
export function parsePlaylistRef(ref: string): string {
	const uriMatch = ref.match(/spotify:playlist:([A-Za-z0-9]+)/);
	if (uriMatch) return uriMatch[1]!;
	const urlMatch = ref.match(/playlist\/([A-Za-z0-9]+)/);
	if (urlMatch) return urlMatch[1]!;
	return ref;
}

function parseArgs(argv: string[]): CliArgs {
	const args: CliArgs = {
		all: false,
		playlists: [],
		apply: false,
		inPlace: false,
		includeReview: false,
		includeLocal: true,
		approvedUris: new Set(),
		help: false,
	};
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		switch (arg) {
			case '--all':
				args.all = true;
				break;
			case '--playlist':
				args.playlists.push(parsePlaylistRef(argv[++i] ?? ''));
				break;
			case '--apply':
				args.apply = true;
				break;
			case '--in-place':
				args.inPlace = true;
				break;
			case '--include-review':
				args.includeReview = true;
				break;
			case '--exclude-local':
				args.includeLocal = false;
				break;
			case '--approve':
				for (const uri of (argv[++i] ?? '').split(',')) {
					if (uri.trim()) args.approvedUris.add(uri.trim());
				}
				break;
			case '--market':
				args.market = (argv[++i] ?? '').toUpperCase();
				break;
			case '--help':
			case '-h':
				args.help = true;
				break;
			default:
				console.warn(`Unknown argument ignored: ${arg}`);
		}
	}
	return args;
}

const HELP = `relink — re-link grayed-out tracks in Spotify playlists

  npm run relink -- --all
  npm run relink -- --playlist <id|url> [--playlist ...]
  npm run relink -- --all --apply
  npm run relink -- --playlist <id> --apply --in-place

Flags:
  --all              Process every playlist you own
  --playlist <ref>   Process a specific playlist (id or URL)
  --apply            Write changes (default: dry run)
  --in-place         Edit the original instead of creating a "(fixed)" copy
  --include-review   Also apply uncertain (review) matches
  --exclude-local    Skip local files (by default they're scanned for review)
  --approve <uris>   Comma-separated replacement URIs to approve
  --market <CC>      Override market (default: account country)
  --help             Show this help
`;

/** Truncate a label so the live progress line stays on one row. */
function truncate(text: string, max = 60): string {
	return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/**
 * Build a progress reporter for one playlist. On a TTY the per-track line
 * updates in place (carriage return); otherwise each event prints on its own
 * line so logs/pipes stay readable.
 */
function makeReporter(index: number, count: number): (event: RelinkEvent) => void {
	const tty = Boolean(process.stdout.isTTY);
	let prevLen = 0;
	return (event) => {
		if (event.type === 'start') {
			console.log(`\n[${index}/${count}] ${event.name}`);
		} else if (event.type === 'fetched') {
			console.log(
				event.toFix === 0
					? `   ${event.total} tracks — nothing unplayable to fix`
					: `   ${event.total} tracks — checking ${event.toFix} unplayable track(s)...`,
			);
		} else if (event.type === 'match') {
			const line = `   [${event.done}/${event.total}] ${truncate(event.label)}`;
			if (tty) {
				process.stdout.write(`\r${line.padEnd(prevLen)}`);
				prevLen = line.length;
				if (event.done === event.total) process.stdout.write('\n');
			} else {
				console.log(line);
			}
		}
	};
}

/** Pick the timestamped report path; never overwrites an existing report. */
function reportPath(stamp: string): string {
	mkdirSync(REPORTS_DIR, { recursive: true });
	return resolve(REPORTS_DIR, `relink-${stamp}.json`);
}

async function resolvePlaylistIds(client: SpotifyClient, args: CliArgs, userId: string): Promise<string[]> {
	if (args.playlists.length > 0) return args.playlists;
	if (!args.all) return [];
	const all = await client.getAllUserPlaylists();
	// Only playlists you own can be modified.
	return all.filter((p) => p.owner.id === userId).map((p) => p.id);
}

async function main(): Promise<void> {
	const args = parseArgs(process.argv.slice(2));
	if (args.help || (!args.all && args.playlists.length === 0)) {
		console.log(HELP);
		return;
	}

	const config = loadConfig();
	const tokens = await createTokenProvider(config);
	const client = new SpotifyClient(tokens);

	const user = await client.getCurrentUser();
	const market = args.market ?? user.country ?? 'US';
	console.log(`Authenticated as ${user.display_name ?? user.id}  (market: ${market})`);
	if (!args.apply) console.log('DRY RUN — no changes will be written. Add --apply to write.');

	const playlistIds = await resolvePlaylistIds(client, args, user.id);
	if (playlistIds.length === 0) {
		console.log('No playlists to process.');
		return;
	}
	console.log(`Scanning ${playlistIds.length} playlist(s)...`);

	const selectOptions: SelectOptions = {
		includeReview: args.includeReview,
		approvedUris: args.approvedUris,
	};

	const plans: PlaylistPlan[] = [];
	for (const [i, id] of playlistIds.entries()) {
		try {
			const plan = await buildPlaylistPlan(client, id, user.id, market, {
				includeLocal: args.includeLocal,
				onEvent: makeReporter(i + 1, playlistIds.length),
			});
			plans.push(plan);
			console.log(renderPlanText(plan));

			if (args.apply) {
				const willWrite = selectedCount(plan, selectOptions);
				if (willWrite === 0) {
					console.log('   (nothing to apply for this playlist)');
					continue;
				}
				// In-place rebuilds the playlist and cannot re-add local files via
				// the API, so refuse rather than silently delete them from the original.
				if (args.inPlace && droppedLocalCount(plan, selectOptions) > 0) {
					console.warn(
						`   ⛔ Skipping in-place: ${droppedLocalCount(plan, selectOptions)} local file(s) would be lost. ` +
							'Use the default new-playlist mode, or replace them first via --include-local + --approve.',
					);
					continue;
				}
				const result = args.inPlace
					? await applyInPlace(client, plan, selectOptions)
					: await applyAsNewPlaylist(client, plan, selectOptions);
				const droppedNote =
					result.droppedLocals > 0 ? `, dropped ${result.droppedLocals} local file(s)` : '';
				console.log(
					`   ✏️  ${result.mode}: "${result.playlistName}" — replaced ${result.replaced}, ${result.trackCount} tracks total${droppedNote}`,
				);
			}
		} catch (err) {
			console.error(`   ⚠️  Failed on playlist ${id}: ${(err as Error).message}`);
		}
	}

	// Build a filesystem-safe timestamp without colons.
	const stamp = new Date().toISOString().replace(/[:.]/g, '-');
	const path = reportPath(stamp);
	const totals = plans.reduce(
		(acc, p) => {
			const b = bucketRelinks(p);
			acc.auto += b.auto.length;
			acc.review += b.review.length;
			acc.noMatch += b.noMatch.length;
			return acc;
		},
		{ auto: 0, review: 0, noMatch: 0 },
	);
	writeFileSync(
		path,
		JSON.stringify(
			{ generatedAt: stamp, market, applied: args.apply, totals, playlists: plans.map(toReportJson) },
			null,
			2,
		),
	);
	console.log(`\nSummary: ✅ ${totals.auto} auto  ⚠️  ${totals.review} review  ❌ ${totals.noMatch} no-match`);
	console.log(`Report written to ${path}`);
	if (!args.apply && totals.auto > 0) {
		console.log('Re-run with --apply to create "(fixed)" playlists.');
	}
}

/** True when this file was run directly (not imported by a test). */
function isMainModule(): boolean {
	const entry = argv[1];
	if (!entry) return false;
	return fileURLToPath(import.meta.url) === resolve(entry);
}

if (isMainModule()) {
	main().catch((err) => {
		console.error(err);
		process.exit(1);
	});
}
