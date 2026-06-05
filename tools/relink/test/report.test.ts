import { describe, expect, it } from 'vitest';
import { bucketRelinks, renderPlanText, toReportJson } from '../src/report.ts';
import type { PlaylistPlan, RelinkEntry } from '../src/relink.ts';
import type { Confidence } from '../src/match.ts';
import { makeTrack } from './fixtures.ts';

function relink(confidence: Confidence): RelinkEntry {
	return {
		original: makeTrack({ is_playable: false }),
		position: 0,
		match: {
			confidence,
			source: 'isrc',
			best: confidence === 'none' ? null : { track: makeTrack({ id: 'rep' }), score: 0.9, reasons: ['x'] },
			alternatives: [],
		},
	};
}

function plan(relinks: RelinkEntry[]): PlaylistPlan {
	return {
		playlistId: 'pl1',
		playlistName: 'Old Favorites',
		ownerId: 'me',
		market: 'US',
		totalTracks: 10,
		originalUris: [],
		entries: [],
		relinks,
		counts: { grayed: relinks.length, local: 0, removed: 0 },
	};
}

describe('bucketRelinks', () => {
	it('splits relinks into auto / review / noMatch', () => {
		const buckets = bucketRelinks(plan([relink('high'), relink('review'), relink('none')]));
		expect(buckets.auto).toHaveLength(1);
		expect(buckets.review).toHaveLength(1);
		expect(buckets.noMatch).toHaveLength(1);
	});
});

describe('renderPlanText', () => {
	it('reports when there is nothing to do', () => {
		expect(renderPlanText(plan([]))).toContain('No grayed-out tracks');
	});
	it('shows an approve hint for review items', () => {
		expect(renderPlanText(plan([relink('review')]))).toContain('--approve');
	});
});

describe('toReportJson', () => {
	it('serializes buckets with replacement details', () => {
		const json = toReportJson(plan([relink('high')])) as { auto: unknown[] };
		expect(json.auto).toHaveLength(1);
	});
});
