/**
 * Classify playlist entries by playability.
 *
 * A "grayed-out" track is one Spotify returns as not playable in the current
 * market (`is_playable === false`) — these are candidates for relinking. Local
 * files and fully-removed tracks cannot be relinked and are reported separately.
 */

import type { SpotifyPlaylistTrack, SpotifyTrack } from './types.ts';

export type EntryStatus = 'playable' | 'grayed' | 'local' | 'removed';

/** A playlist entry tagged with its position and playability status. */
export interface ClassifiedEntry {
	/** Zero-based position within the playlist. */
	position: number;
	status: EntryStatus;
	/** Null only when status is 'removed'. */
	track: SpotifyTrack | null;
	addedAt: string | null;
}

/** Classify a single playlist item. */
export function classifyEntry(item: SpotifyPlaylistTrack, position: number): ClassifiedEntry {
	const base = { position, track: item.track, addedAt: item.added_at };

	if (item.track === null) {
		return { ...base, status: 'removed' };
	}
	if (item.is_local || item.track.is_local) {
		return { ...base, status: 'local' };
	}
	// `is_playable` is only present when the request used a `market` param.
	// Treat an explicit `false` as grayed; absent/true means playable.
	if (item.track.is_playable === false) {
		return { ...base, status: 'grayed' };
	}
	return { ...base, status: 'playable' };
}

/** Classify every entry in a playlist, preserving order. */
export function classifyEntries(items: SpotifyPlaylistTrack[]): ClassifiedEntry[] {
	return items.map((item, index) => classifyEntry(item, index));
}

/** Return only the grayed-out (relinkable) entries. */
export function grayedEntries(entries: ClassifiedEntry[]): ClassifiedEntry[] {
	return entries.filter((e) => e.status === 'grayed');
}

/** Return only the local-file entries (optionally relinkable via search). */
export function localEntries(entries: ClassifiedEntry[]): ClassifiedEntry[] {
	return entries.filter((e) => e.status === 'local');
}
