/**
 * Orchestration: for each grayed-out track in a playlist, run the search
 * cascade and pick a replacement. This is the I/O layer that wires the pure
 * `match` logic to the Spotify `client`.
 *
 * Search cascade (stops as soon as a 'high'-confidence match is found):
 *   1. ISRC          — `isrc:<code>` (exact recording)
 *   2. track+artist+album — narrows to the same release (good for remasters)
 *   3. track+artist  — album dropped (the original album is often the dead one)
 */

import type { SpotifyClient } from './client.ts';
import type { ClassifiedEntry } from './detect.ts';
import { classifyEntries, grayedEntries, localEntries } from './detect.ts';
import { chooseBestMatch, type MatchResult } from './match.ts';
import type { SpotifyTrack } from './types.ts';

/** What kind of unplayable entry this relink is fixing. */
export type RelinkKind = 'grayed' | 'local';

export interface RelinkEntry {
	/** The grayed-out or local-file original. */
	original: SpotifyTrack;
	position: number;
	kind: RelinkKind;
	match: MatchResult;
}

export interface PlaylistPlan {
	playlistId: string;
	playlistName: string;
	ownerId: string;
	market: string;
	totalTracks: number;
	/** Classified entries in playlist order; used to rebuild the track list. */
	entries: ClassifiedEntry[];
	/** One per grayed (and, if enabled, local) track, with its replacement. */
	relinks: RelinkEntry[];
	counts: {
		grayed: number;
		local: number;
		removed: number;
	};
}

function quote(value: string): string {
	return value.replace(/["]/g, ' ').trim();
}

/** Find a replacement for one grayed track by walking the search cascade. */
export async function findReplacement(
	client: SpotifyClient,
	original: SpotifyTrack,
	market: string,
): Promise<MatchResult> {
	const artist = original.artists[0]?.name ?? '';
	const isrc = original.external_ids?.isrc;

	// Tier 1: ISRC — same recording, highest confidence.
	if (isrc) {
		const byIsrc = await client.searchTracks(`isrc:${isrc}`, market, 10);
		const isrcMatch = chooseBestMatch(original, byIsrc, 'isrc', true);
		if (isrcMatch.confidence === 'high') return isrcMatch;
	}

	// Tier 2: track + artist + album.
	const albumName = original.album?.name;
	if (albumName) {
		const q = `track:"${quote(original.name)}" artist:"${quote(artist)}" album:"${quote(albumName)}"`;
		const byAlbum = await client.searchTracks(q, market, 20);
		const albumMatch = chooseBestMatch(original, byAlbum, 'album');
		if (albumMatch.confidence === 'high') return albumMatch;
	}

	// Tier 3: track + artist (album dropped).
	const q = `track:"${quote(original.name)}" artist:"${quote(artist)}"`;
	const bySearch = await client.searchTracks(q, market, 20);
	return chooseBestMatch(original, bySearch, 'search');
}

/**
 * Local-file matches lack an ISRC and rely on (often messy) ID3 metadata, so
 * they are never auto-applied: cap any 'high' result down to 'review' so the
 * user explicitly approves them.
 */
function capLocalConfidence(match: MatchResult): MatchResult {
	if (match.confidence !== 'high') return match;
	const best = match.best
		? { ...match.best, reasons: [...match.best.reasons, 'local file — needs review'] }
		: null;
	return { ...match, confidence: 'review', best };
}

export interface BuildPlanOptions {
	/** Also attempt to replace local files (default false). */
	includeLocal?: boolean;
}

/**
 * Build a full relink plan for one playlist: classify entries, then find a
 * replacement for each grayed-out track (and, when enabled, each local file).
 * Performs no writes.
 */
export async function buildPlaylistPlan(
	client: SpotifyClient,
	playlistId: string,
	ownerId: string,
	market: string,
	options: BuildPlanOptions = {},
): Promise<PlaylistPlan> {
	const playlist = await client.getPlaylist(playlistId);
	const items = await client.getAllPlaylistTracks(playlistId, market);
	const entries = classifyEntries(items);

	const relinks: RelinkEntry[] = [];

	for (const entry of grayedEntries(entries)) {
		if (!entry.track) continue;
		const match = await findReplacement(client, entry.track, market);
		relinks.push({ original: entry.track, position: entry.position, kind: 'grayed', match });
	}

	if (options.includeLocal) {
		for (const entry of localEntries(entries)) {
			if (!entry.track) continue;
			const match = capLocalConfidence(await findReplacement(client, entry.track, market));
			relinks.push({ original: entry.track, position: entry.position, kind: 'local', match });
		}
	}

	// Preserve playlist order regardless of which buckets were scanned.
	relinks.sort((a, b) => a.position - b.position);

	return {
		playlistId,
		playlistName: playlist.name,
		ownerId,
		market,
		totalTracks: entries.length,
		entries,
		relinks,
		counts: {
			grayed: entries.filter((e) => e.status === 'grayed').length,
			local: entries.filter((e) => e.status === 'local').length,
			removed: entries.filter((e) => e.status === 'removed').length,
		},
	};
}
