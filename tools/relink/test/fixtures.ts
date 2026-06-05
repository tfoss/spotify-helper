import type { ClassifiedEntry, EntryStatus } from '../src/detect.ts';
import type { SpotifyPlaylistTrack, SpotifyTrack } from '../src/types.ts';

let counter = 0;

/** Build a SpotifyTrack with sensible defaults for tests. */
export function makeTrack(overrides: Partial<SpotifyTrack> = {}): SpotifyTrack {
	const id = overrides.id ?? `track${counter++}`;
	return {
		id,
		uri: overrides.uri ?? `spotify:track:${id}`,
		name: 'Dear Chicago',
		artists: [{ id: 'a1', name: 'Ryan Adams' }],
		album: { name: 'Demolition', release_date: '2002-09-24' },
		duration_ms: 133_000,
		popularity: 50,
		is_playable: true,
		is_local: false,
		external_ids: { isrc: 'USAB12345678' },
		...overrides,
	};
}

/** Build a classified playlist entry for apply/report tests. */
export function makeEntry(
	position: number,
	status: EntryStatus,
	track: SpotifyTrack | null,
): ClassifiedEntry {
	return { position, status, track, addedAt: '2014-02-16T00:00:00Z' };
}

/** Build a playlist item wrapping a track (or null for a removed track). */
export function makeItem(
	track: SpotifyTrack | null,
	overrides: Partial<SpotifyPlaylistTrack> = {},
): SpotifyPlaylistTrack {
	return {
		added_at: '2014-02-16T00:00:00Z',
		is_local: false,
		track,
		...overrides,
	};
}
