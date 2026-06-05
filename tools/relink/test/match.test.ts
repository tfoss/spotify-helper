import { describe, expect, it } from 'vitest';
import {
	albumScore,
	artistScore,
	chooseBestMatch,
	classifyConfidence,
	coreTitle,
	durationScore,
	hasVariantMismatch,
	HIGH_THRESHOLD,
	normalize,
	scoreCandidate,
	titleScore,
	tokenSimilarity,
} from '../src/match.ts';
import { makeTrack } from './fixtures.ts';

describe('normalize', () => {
	it('lowercases, strips diacritics and punctuation', () => {
		expect(normalize('Café del  Mar!')).toBe('cafe del mar');
	});
});

describe('coreTitle', () => {
	it('strips parenthetical qualifiers', () => {
		expect(coreTitle('Dreams (Remastered 2004)')).toBe('dreams');
	});
	it('strips trailing dash qualifiers', () => {
		expect(coreTitle('Dreams - Live at Wembley')).toBe('dreams');
	});
	it('strips feat. credits', () => {
		expect(coreTitle('Forever feat. Drake')).toBe('forever');
	});
});

describe('tokenSimilarity', () => {
	it('is 1 for identical text', () => {
		expect(tokenSimilarity('hello world', 'world hello')).toBe(1);
	});
	it('is 0 for disjoint text', () => {
		expect(tokenSimilarity('abc', 'xyz')).toBe(0);
	});
});

describe('artistScore', () => {
	it('is 1 when all original artists are credited', () => {
		const original = makeTrack({ artists: [{ id: '1', name: 'Ryan Adams' }] });
		const candidate = makeTrack({ artists: [{ id: '2', name: 'Ryan Adams' }] });
		expect(artistScore(original, candidate)).toBe(1);
	});
	it('is 0 for a different artist', () => {
		const original = makeTrack({ artists: [{ id: '1', name: 'Ryan Adams' }] });
		const candidate = makeTrack({ artists: [{ id: '2', name: 'Bryan Adams' }] });
		expect(artistScore(original, candidate)).toBe(0);
	});
});

describe('titleScore', () => {
	it('is 1 when core titles match despite a remaster tag', () => {
		const original = makeTrack({ name: 'Dear Chicago' });
		const candidate = makeTrack({ name: 'Dear Chicago (Remastered)' });
		expect(titleScore(original, candidate)).toBe(1);
	});
});

describe('durationScore', () => {
	it('is 1 within 2 seconds', () => {
		const original = makeTrack({ duration_ms: 133_000 });
		const candidate = makeTrack({ duration_ms: 134_500 });
		expect(durationScore(original, candidate)).toBe(1);
	});
	it('is 0 beyond the tolerance', () => {
		const original = makeTrack({ duration_ms: 133_000 });
		const candidate = makeTrack({ duration_ms: 200_000 });
		expect(durationScore(original, candidate)).toBe(0);
	});
});

describe('albumScore', () => {
	it('rewards matching album names', () => {
		const original = makeTrack({ album: { name: 'Demolition' } });
		const candidate = makeTrack({ album: { name: 'Demolition' } });
		expect(albumScore(original, candidate)).toBe(1);
	});
});

describe('hasVariantMismatch', () => {
	it('flags a live candidate for a studio original', () => {
		const original = makeTrack({ name: 'Dear Chicago' });
		const candidate = makeTrack({ name: 'Dear Chicago (Live)' });
		expect(hasVariantMismatch(original, candidate)).toBe(true);
	});
	it('does not flag a remaster (same recording)', () => {
		const original = makeTrack({ name: 'Dear Chicago' });
		const candidate = makeTrack({ name: 'Dear Chicago - Remastered 2014' });
		expect(hasVariantMismatch(original, candidate)).toBe(false);
	});
	it('does not flag when both are live', () => {
		const original = makeTrack({ name: 'Dear Chicago (Live)' });
		const candidate = makeTrack({ name: 'Dear Chicago - Live' });
		expect(hasVariantMismatch(original, candidate)).toBe(false);
	});
});

describe('scoreCandidate', () => {
	it('scores a near-identical re-release very high', () => {
		const original = makeTrack();
		const candidate = makeTrack({ id: 'new', duration_ms: 133_500 });
		expect(scoreCandidate(original, candidate).score).toBeGreaterThan(HIGH_THRESHOLD);
	});
	it('penalizes a live version', () => {
		const original = makeTrack();
		const studio = makeTrack({ id: 'studio' });
		const live = makeTrack({ id: 'live', name: 'Dear Chicago (Live)' });
		expect(scoreCandidate(original, live).score).toBeLessThan(scoreCandidate(original, studio).score);
	});
});

describe('chooseBestMatch', () => {
	it('treats a playable ISRC hit as high confidence', () => {
		const original = makeTrack();
		const candidate = makeTrack({ id: 'reissue' });
		const result = chooseBestMatch(original, [candidate], 'isrc', true);
		expect(result.confidence).toBe('high');
		expect(result.best?.track.id).toBe('reissue');
	});

	it('excludes the original track itself', () => {
		const original = makeTrack({ id: 'same' });
		const result = chooseBestMatch(original, [makeTrack({ id: 'same' })], 'search');
		expect(result.confidence).toBe('none');
		expect(result.best).toBeNull();
	});

	it('ignores unplayable candidates', () => {
		const original = makeTrack({ id: 'orig' });
		const dead = makeTrack({ id: 'dead', is_playable: false });
		const result = chooseBestMatch(original, [dead], 'search');
		expect(result.confidence).toBe('none');
	});

	it('returns a strong studio re-release as high', () => {
		const original = makeTrack({ id: 'orig' });
		const reissue = makeTrack({ id: 'reissue', duration_ms: 133_200 });
		const result = chooseBestMatch(original, [reissue], 'search');
		expect(result.confidence).toBe('high');
		expect(result.best?.track.id).toBe('reissue');
	});

	it('buckets a live-only alternative as review, not high', () => {
		const original = makeTrack({ id: 'orig' });
		const live = makeTrack({ id: 'live', name: 'Dear Chicago - Live at the Ryman' });
		const result = chooseBestMatch(original, [live], 'search');
		expect(result.confidence).toBe('review');
	});

	it('prefers the higher-scoring candidate and lists alternatives', () => {
		const original = makeTrack({ id: 'orig' });
		const good = makeTrack({ id: 'good', duration_ms: 133_100 });
		const live = makeTrack({ id: 'live', name: 'Dear Chicago (Live)' });
		const result = chooseBestMatch(original, [live, good], 'search');
		expect(result.best?.track.id).toBe('good');
		expect(result.alternatives.map((a) => a.track.id)).toContain('live');
	});
});

describe('classifyConfidence', () => {
	it('rejects a wrong-artist match below review threshold', () => {
		const original = makeTrack({ name: 'Dear Chicago', artists: [{ id: '1', name: 'Ryan Adams' }] });
		const wrong = makeTrack({
			id: 'wrong',
			name: 'Totally Different Song',
			artists: [{ id: '2', name: 'Someone Else' }],
			duration_ms: 250_000,
			album: { name: 'Other' },
		});
		expect(classifyConfidence(original, scoreCandidate(original, wrong))).toBe('none');
	});
});
