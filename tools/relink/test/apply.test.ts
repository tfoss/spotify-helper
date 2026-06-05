import { describe, expect, it } from 'vitest';
import { buildFinalUris, isSelected, selectedCount } from '../src/apply.ts';
import type { PlaylistPlan, RelinkEntry } from '../src/relink.ts';
import type { Confidence } from '../src/match.ts';
import { makeTrack } from './fixtures.ts';

function relink(position: number, confidence: Confidence, replacementUri: string | null): RelinkEntry {
	const original = makeTrack({ id: `orig${position}`, is_playable: false });
	const best = replacementUri
		? { track: makeTrack({ id: `rep${position}`, uri: replacementUri }), score: 0.9, reasons: [] }
		: null;
	return {
		original,
		position,
		match: { confidence, source: 'search', best, alternatives: [] },
	};
}

function plan(originalUris: (string | null)[], relinks: RelinkEntry[]): PlaylistPlan {
	return {
		playlistId: 'pl1',
		playlistName: 'Old Favorites',
		ownerId: 'me',
		market: 'US',
		totalTracks: originalUris.length,
		originalUris,
		entries: [],
		relinks,
		counts: { grayed: relinks.length, local: 0, removed: 0 },
	};
}

describe('isSelected', () => {
	const opts = {};
	it('selects high-confidence matches', () => {
		expect(isSelected(relink(0, 'high', 'spotify:track:A'), opts)).toBe(true);
	});
	it('skips review matches by default', () => {
		expect(isSelected(relink(0, 'review', 'spotify:track:A'), opts)).toBe(false);
	});
	it('includes review matches when includeReview is set', () => {
		expect(isSelected(relink(0, 'review', 'spotify:track:A'), { includeReview: true })).toBe(true);
	});
	it('selects an explicitly approved review match', () => {
		const entry = relink(0, 'review', 'spotify:track:A');
		expect(isSelected(entry, { approvedUris: new Set(['spotify:track:A']) })).toBe(true);
	});
	it('skips entries with no replacement', () => {
		expect(isSelected(relink(0, 'none', null), opts)).toBe(false);
	});
});

describe('buildFinalUris', () => {
	it('substitutes high-confidence replacements at their positions', () => {
		const p = plan(
			['spotify:track:keep0', 'spotify:track:gray1', 'spotify:track:keep2'],
			[relink(1, 'high', 'spotify:track:fixed1')],
		);
		expect(buildFinalUris(p, {})).toEqual([
			'spotify:track:keep0',
			'spotify:track:fixed1',
			'spotify:track:keep2',
		]);
	});

	it('keeps the original URI for unselected (review) entries', () => {
		const p = plan(
			['spotify:track:keep0', 'spotify:track:gray1'],
			[relink(1, 'review', 'spotify:track:fixed1')],
		);
		expect(buildFinalUris(p, {})).toEqual(['spotify:track:keep0', 'spotify:track:gray1']);
	});

	it('drops removed (null) entries', () => {
		const p = plan(['spotify:track:keep0', null, 'spotify:track:keep2'], []);
		expect(buildFinalUris(p, {})).toEqual(['spotify:track:keep0', 'spotify:track:keep2']);
	});
});

describe('selectedCount', () => {
	it('counts only entries that will be written', () => {
		const p = plan(
			['a', 'b', 'c'],
			[relink(0, 'high', 'spotify:track:A'), relink(1, 'review', 'spotify:track:B'), relink(2, 'none', null)],
		);
		expect(selectedCount(p, {})).toBe(1);
		expect(selectedCount(p, { includeReview: true })).toBe(2);
	});
});
