import { describe, it, expect } from 'vitest';
import type {
	ClassifiedEntry,
	PlaylistPlan,
	RelinkEntry,
	SpotifyTrack,
} from '@spotify-helper/relink-core';
import {
	approvedUrisFor,
	candidatesFor,
	defaultSelections,
	omittedTracks,
	relinkKey,
	spotifyTrackUrl,
	totalSelected,
} from '../../../src/lib/relink/scan';

function track(id: string, name = 'Song'): SpotifyTrack {
	return {
		id,
		uri: `spotify:track:${id}`,
		name,
		artists: [{ id: 'a', name: 'Artist' }],
		album: { name: 'Album' },
		duration_ms: 200_000,
	};
}

function entry(
	position: number,
	confidence: 'high' | 'review' | 'none',
	bestId: string | null,
	altIds: string[] = [],
): RelinkEntry {
	return {
		original: { ...track(`orig${position}`), is_playable: false },
		position,
		kind: 'grayed',
		match: {
			confidence,
			source: 'isrc',
			best: bestId ? { track: track(bestId), score: 0.9, reasons: [] } : null,
			alternatives: altIds.map((id) => ({ track: track(id), score: 0.7, reasons: [] })),
		},
	};
}

function plan(id: string, relinks: RelinkEntry[]): PlaylistPlan {
	return {
		playlistId: id,
		playlistName: `Playlist ${id}`,
		ownerId: 'me',
		market: 'US',
		totalTracks: relinks.length,
		entries: [],
		relinks,
		counts: { grayed: relinks.length, local: 0, removed: 0 },
	};
}

function classified(
	position: number,
	status: ClassifiedEntry['status'],
	t: SpotifyTrack | null,
): ClassifiedEntry {
	return { position, status, track: t, addedAt: null };
}

describe('relinkKey', () => {
	it('combines playlist id and position', () => {
		expect(relinkKey('pl1', 3)).toBe('pl1:3');
	});
});

describe('omittedTracks', () => {
	// 1 playable, 1 local (scanned, position 1), 1 removed.
	const localTrack = { ...track('loc'), uri: 'spotify:local:foo', is_local: true };
	const base: PlaylistPlan = {
		playlistId: 'pl1',
		playlistName: 'Playlist pl1',
		ownerId: 'me',
		market: 'US',
		totalTracks: 3,
		entries: [
			classified(0, 'playable', track('ok')),
			classified(1, 'local', localTrack),
			classified(2, 'removed', null),
		],
		relinks: [{ ...entry(1, 'review', 'rep1'), kind: 'local' }],
		counts: { grayed: 0, local: 1, removed: 1 },
	};

	it('lists un-replaced local files and counts removed tracks', () => {
		const result = omittedTracks(base, {});
		expect(result.local).toHaveLength(1);
		expect(result.local[0]!.track?.name).toBe('Song');
		expect(result.removed).toBe(1);
	});

	it('does not omit a local file once a replacement is selected', () => {
		const result = omittedTracks(base, { 'pl1:1': 'spotify:track:rep1' });
		expect(result.local).toHaveLength(0);
		expect(result.removed).toBe(1);
	});
});

describe('defaultSelections', () => {
	it('pre-selects high-confidence best, skips review and no-match', () => {
		const p = plan('pl1', [
			entry(0, 'high', 'rep0'),
			entry(1, 'review', 'rep1'),
			entry(2, 'none', null),
		]);
		const sel = defaultSelections([p]);
		expect(sel['pl1:0']).toBe('spotify:track:rep0');
		expect(sel['pl1:1']).toBeNull();
		expect(sel['pl1:2']).toBeNull();
	});
});

describe('approvedUrisFor', () => {
	it('collects only non-null selections for the plan', () => {
		const p = plan('pl1', [entry(0, 'high', 'rep0'), entry(1, 'review', 'rep1')]);
		const sel = { 'pl1:0': 'spotify:track:rep0', 'pl1:1': null };
		expect([...approvedUrisFor(p, sel)]).toEqual(['spotify:track:rep0']);
	});

	it('includes a manually approved review selection', () => {
		const p = plan('pl1', [entry(1, 'review', 'rep1')]);
		const sel = { 'pl1:1': 'spotify:track:rep1' };
		expect([...approvedUrisFor(p, sel)]).toEqual(['spotify:track:rep1']);
	});
});

describe('totalSelected', () => {
	it('counts approved replacements across plans', () => {
		const plans = [
			plan('pl1', [entry(0, 'high', 'rep0')]),
			plan('pl2', [entry(0, 'high', 'rep1'), entry(1, 'review', 'rep2')]),
		];
		const sel = defaultSelections(plans);
		// two high-confidence pre-selected, the review one skipped
		expect(totalSelected(plans, sel)).toBe(2);
	});
});

describe('candidatesFor', () => {
	it('lists best first, then alternatives', () => {
		const e = entry(0, 'review', 'best', ['alt1', 'alt2']);
		expect(candidatesFor(e).map((c) => c.uri)).toEqual([
			'spotify:track:best',
			'spotify:track:alt1',
			'spotify:track:alt2',
		]);
	});

	it('returns nothing when there is no match', () => {
		expect(candidatesFor(entry(0, 'none', null))).toEqual([]);
	});
});

describe('spotifyTrackUrl', () => {
	it('builds a web URL from a catalog track URI', () => {
		expect(spotifyTrackUrl('spotify:track:6rqhFgbbKwnb9MLmUQDhG6')).toBe(
			'https://open.spotify.com/track/6rqhFgbbKwnb9MLmUQDhG6',
		);
	});
	it('returns null for local-file URIs', () => {
		expect(spotifyTrackUrl('spotify:local:Artist:Album:Track:200')).toBeNull();
	});
	it('returns null for a malformed URI', () => {
		expect(spotifyTrackUrl('not-a-uri')).toBeNull();
	});
});
