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
import { classifyEntries, grayedEntries } from './detect.ts';
import { chooseBestMatch, type MatchResult } from './match.ts';
import type { SpotifyTrack } from './types.ts';

export interface RelinkEntry {
	/** The grayed-out original. */
	original: SpotifyTrack;
	position: number;
	match: MatchResult;
}

export interface PlaylistPlan {
	playlistId: string;
	playlistName: string;
	ownerId: string;
	market: string;
	totalTracks: number;
	/** Ordered URIs of every entry, used to rebuild the playlist. */
	originalUris: (string | null)[];
	entries: ClassifiedEntry[];
	/** One per grayed track, with its proposed replacement. */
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
 * Build a full relink plan for one playlist: classify entries, then find a
 * replacement for each grayed-out track. Performs no writes.
 */
export async function buildPlaylistPlan(
	client: SpotifyClient,
	playlistId: string,
	ownerId: string,
	market: string,
): Promise<PlaylistPlan> {
	const playlist = await client.getPlaylist(playlistId);
	const items = await client.getAllPlaylistTracks(playlistId, market);
	const entries = classifyEntries(items);

	const relinks: RelinkEntry[] = [];
	for (const entry of grayedEntries(entries)) {
		if (!entry.track) continue;
		const match = await findReplacement(client, entry.track, market);
		relinks.push({ original: entry.track, position: entry.position, match });
	}

	return {
		playlistId,
		playlistName: playlist.name,
		ownerId,
		market,
		totalTracks: entries.length,
		originalUris: entries.map((e) => e.track?.uri ?? null),
		entries,
		relinks,
		counts: {
			grayed: entries.filter((e) => e.status === 'grayed').length,
			local: entries.filter((e) => e.status === 'local').length,
			removed: entries.filter((e) => e.status === 'removed').length,
		},
	};
}
