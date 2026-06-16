import { describe, expect, it } from 'vitest';
import { buildPlaylistPlan, type RelinkEvent } from '../src/relink';
import { buildFinalUris } from '../src/apply';
import type { RelinkReadClient, SpotifyPlaylistTrack, SpotifyTrack } from '../src/types';
import { makeItem, makeTrack } from './fixtures';

/**
 * Build a fake read client: the playlist returns `items`, and every search
 * returns `searchResult` (a strong match by default).
 */
function fakeClient(items: SpotifyPlaylistTrack[], searchResult: SpotifyTrack[]): RelinkReadClient {
	return {
		getPlaylist: async () => ({ name: 'Old Favorites' }),
		getAllPlaylistTracks: async () => items,
		searchTracks: async () => searchResult,
	};
}

describe('buildPlaylistPlan — local files', () => {
	const localItem = makeItem(
		makeTrack({ id: '', uri: 'spotify:local:foo', is_local: true, external_ids: undefined }),
		{ is_local: true },
	);
	// A near-perfect catalog match for the local file.
	const strongMatch = [makeTrack({ id: 'real', uri: 'spotify:track:real', duration_ms: 133_200 })];

	it('ignores local files by default', async () => {
		const client = fakeClient([localItem], strongMatch);
		const plan = await buildPlaylistPlan(client, 'pl1', 'me', 'US');
		expect(plan.relinks).toHaveLength(0);
		expect(plan.counts.local).toBe(1);
	});

	it('relinks local files when includeLocal is set', async () => {
		const client = fakeClient([localItem], strongMatch);
		const plan = await buildPlaylistPlan(client, 'pl1', 'me', 'US', { includeLocal: true });
		expect(plan.relinks).toHaveLength(1);
		expect(plan.relinks[0]!.kind).toBe('local');
	});

	it('never auto-applies a local match — caps high confidence to review', async () => {
		const client = fakeClient([localItem], strongMatch);
		const plan = await buildPlaylistPlan(client, 'pl1', 'me', 'US', { includeLocal: true });
		// Same metadata would score 'high' for a catalog track; locals are capped.
		expect(plan.relinks[0]!.match.confidence).toBe('review');
		expect(plan.relinks[0]!.match.best?.reasons).toContain('local file — needs review');
	});

	it('keeps grayed and local relinks ordered by position', async () => {
		const grayed = makeItem(makeTrack({ id: 'g', uri: 'spotify:track:g', is_playable: false }));
		const client = fakeClient([localItem, grayed], strongMatch);
		const plan = await buildPlaylistPlan(client, 'pl1', 'me', 'US', { includeLocal: true });
		expect(plan.relinks.map((r) => r.position)).toEqual([0, 1]);
	});
});

describe('buildPlaylistPlan + buildFinalUris — full new-playlist copy', () => {
	it('preserves working tracks when applying only approved replacements (onlyApproved)', async () => {
		// 4 playable + 6 grayed, mirroring the reported scenario.
		const items: SpotifyPlaylistTrack[] = [];
		for (let i = 0; i < 4; i++) {
			items.push(makeItem(makeTrack({ id: `ok${i}`, uri: `spotify:track:ok${i}`, is_playable: true })));
		}
		for (let i = 0; i < 6; i++) {
			items.push(
				makeItem(makeTrack({ id: `gray${i}`, uri: `spotify:track:gray${i}`, is_playable: false })),
			);
		}
		const replacement = makeTrack({ id: 'real', uri: 'spotify:track:real', duration_ms: 133_200 });
		const client = fakeClient(items, [replacement]);

		const plan = await buildPlaylistPlan(client, 'pl1', 'me', 'US');
		expect(plan.relinks).toHaveLength(6);

		// User approves all 6 replacements; web app applies with onlyApproved.
		const approvedUris = new Set(['spotify:track:real']);
		const uris = buildFinalUris(plan, { onlyApproved: true, approvedUris });

		// Expect all 10 positions: 4 originals preserved + 6 replacements.
		expect(uris).toHaveLength(10);
		for (let i = 0; i < 4; i++) {
			expect(uris).toContain(`spotify:track:ok${i}`);
		}
	});
});

describe('buildPlaylistPlan — progress events', () => {
	it('emits start, fetched, and one match event per track to fix', async () => {
		const grayed = makeItem(makeTrack({ id: 'g', uri: 'spotify:track:g', is_playable: false }));
		const playable = makeItem(makeTrack({ id: 'ok', uri: 'spotify:track:ok' }));
		const client = fakeClient([playable, grayed], [
			makeTrack({ id: 'real', uri: 'spotify:track:real', duration_ms: 133_200 }),
		]);

		const events: RelinkEvent[] = [];
		await buildPlaylistPlan(client, 'pl1', 'me', 'US', { onEvent: (e) => events.push(e) });

		expect(events[0]).toEqual({ type: 'start', playlistId: 'pl1', name: 'Old Favorites' });
		expect(events[1]).toEqual({ type: 'fetched', total: 2, toFix: 1 });
		const matches = events.filter((e) => e.type === 'match');
		expect(matches).toHaveLength(1);
		expect(matches[0]).toMatchObject({ done: 1, total: 1 });
	});
});
