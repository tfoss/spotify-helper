import { describe, expect, it } from 'vitest';
import { buildFinalUris, droppedLocalCount, isSelected, selectedCount } from '../src/apply';
import type { ClassifiedEntry } from '../src/detect';
import type { PlaylistPlan, RelinkEntry, RelinkKind } from '../src/relink';
import type { Confidence } from '../src/match';
import { makeEntry, makeTrack } from './fixtures';

function relink(
	position: number,
	confidence: Confidence,
	replacementUri: string | null,
	kind: RelinkKind = 'grayed',
): RelinkEntry {
	const original = makeTrack({ id: `orig${position}`, is_playable: false });
	const best = replacementUri
		? { track: makeTrack({ id: `rep${position}`, uri: replacementUri }), score: 0.9, reasons: [] }
		: null;
	return {
		original,
		position,
		kind,
		match: { confidence, source: 'search', best, alternatives: [] },
	};
}

function plan(entries: ClassifiedEntry[], relinks: RelinkEntry[]): PlaylistPlan {
	return {
		playlistId: 'pl1',
		playlistName: 'Old Favorites',
		ownerId: 'me',
		market: 'US',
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

/** Shorthand for a playable entry at a position with a given uri. */
function playable(position: number, uri: string): ClassifiedEntry {
	return makeEntry(position, 'playable', makeTrack({ id: uri, uri }));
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

	describe('onlyApproved mode', () => {
		it('writes only approved URIs, even skipping high-confidence ones', () => {
			const high = relink(0, 'high', 'spotify:track:HIGH');
			const opts = { onlyApproved: true, approvedUris: new Set(['spotify:track:OTHER']) };
			expect(isSelected(high, opts)).toBe(false);
		});
		it('selects an approved URI in onlyApproved mode', () => {
			const entry = relink(0, 'review', 'spotify:track:A');
			expect(isSelected(entry, { onlyApproved: true, approvedUris: new Set(['spotify:track:A']) })).toBe(
				true,
			);
		});
	});
});

describe('buildFinalUris', () => {
	it('substitutes high-confidence replacements at their positions', () => {
		const entries = [
			playable(0, 'spotify:track:keep0'),
			makeEntry(1, 'grayed', makeTrack({ uri: 'spotify:track:gray1', is_playable: false })),
			playable(2, 'spotify:track:keep2'),
		];
		const p = plan(entries, [relink(1, 'high', 'spotify:track:fixed1')]);
		expect(buildFinalUris(p, {})).toEqual([
			'spotify:track:keep0',
			'spotify:track:fixed1',
			'spotify:track:keep2',
		]);
	});

	it('keeps the original (grayed) URI for unselected review entries', () => {
		const entries = [
			playable(0, 'spotify:track:keep0'),
			makeEntry(1, 'grayed', makeTrack({ uri: 'spotify:track:gray1', is_playable: false })),
		];
		const p = plan(entries, [relink(1, 'review', 'spotify:track:fixed1')]);
		expect(buildFinalUris(p, {})).toEqual(['spotify:track:keep0', 'spotify:track:gray1']);
	});

	it('drops removed (null) entries', () => {
		const entries = [
			playable(0, 'spotify:track:keep0'),
			makeEntry(1, 'removed', null),
			playable(2, 'spotify:track:keep2'),
		];
		expect(buildFinalUris(plan(entries, []), {})).toEqual([
			'spotify:track:keep0',
			'spotify:track:keep2',
		]);
	});

	it('drops un-replaced local files (API cannot re-add them)', () => {
		const entries = [
			playable(0, 'spotify:track:keep0'),
			makeEntry(1, 'local', makeTrack({ uri: 'spotify:local:foo', is_local: true })),
		];
		expect(buildFinalUris(plan(entries, []), {})).toEqual(['spotify:track:keep0']);
	});

	it('substitutes an approved local replacement instead of dropping it', () => {
		const entries = [
			playable(0, 'spotify:track:keep0'),
			makeEntry(1, 'local', makeTrack({ uri: 'spotify:local:foo', is_local: true })),
		];
		const p = plan(entries, [relink(1, 'review', 'spotify:track:realfoo', 'local')]);
		const uris = buildFinalUris(p, { approvedUris: new Set(['spotify:track:realfoo']) });
		expect(uris).toEqual(['spotify:track:keep0', 'spotify:track:realfoo']);
	});
});

describe('droppedLocalCount', () => {
	it('counts only local entries without a selected replacement', () => {
		const entries = [
			makeEntry(0, 'local', makeTrack({ uri: 'spotify:local:a', is_local: true })),
			makeEntry(1, 'local', makeTrack({ uri: 'spotify:local:b', is_local: true })),
		];
		const p = plan(entries, [relink(0, 'review', 'spotify:track:fixedA', 'local')]);
		// position 0 approved -> kept; position 1 has no relink -> dropped
		expect(droppedLocalCount(p, { approvedUris: new Set(['spotify:track:fixedA']) })).toBe(1);
	});
});

describe('selectedCount', () => {
	it('counts only entries that will be written', () => {
		const p = plan(
			[],
			[relink(0, 'high', 'spotify:track:A'), relink(1, 'review', 'spotify:track:B'), relink(2, 'none', null)],
		);
		expect(selectedCount(p, {})).toBe(1);
		expect(selectedCount(p, { includeReview: true })).toBe(2);
	});
});
