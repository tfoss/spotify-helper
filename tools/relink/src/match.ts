/**
 * Pure matching logic: given an original (grayed-out) track and a pool of
 * candidate tracks returned from search, score and pick the best playable
 * replacement, and classify the confidence of that choice.
 *
 * This module performs no I/O so it is fully unit-testable. The search cascade
 * (ISRC -> track+artist+album -> track+artist) lives in `relink.ts`.
 */

import type { SpotifyTrack } from './types.ts';

export type Confidence = 'high' | 'review' | 'none';
export type MatchSource = 'isrc' | 'album' | 'search';

export interface ScoredCandidate {
	track: SpotifyTrack;
	score: number;
	/** Human-readable scoring notes, useful in the review report. */
	reasons: string[];
}

export interface MatchResult {
	confidence: Confidence;
	source: MatchSource;
	/** Null when confidence is 'none'. */
	best: ScoredCandidate | null;
	/** Alternative candidates (best-first, excluding `best`), for review. */
	alternatives: ScoredCandidate[];
}

// --- Tunable constants ----------------------------------------------------

/** Weights for the composite score (sum = 1.0). */
const WEIGHTS = { artist: 0.4, title: 0.35, duration: 0.15, album: 0.1 } as const;

/** Score at/above which a non-ISRC match is auto-applied. */
export const HIGH_THRESHOLD = 0.85;
/** Score at/above which a match is surfaced for manual review. */
export const REVIEW_THRESHOLD = 0.6;

/** Duration delta (ms) at which the duration sub-score reaches zero. */
const DURATION_TOLERANCE_MS = 8_000;
/** Delta (ms) within which duration is considered effectively identical. */
const DURATION_EXACT_MS = 2_000;

/**
 * Variant qualifiers that change the *recording* (not just the master). A
 * candidate carrying one of these that the original lacks is disqualified from
 * auto-apply, because it is a different performance.
 */
const VARIANT_TOKENS = [
	'live',
	'remix',
	'acoustic',
	'demo',
	'karaoke',
	'instrumental',
	'commentary',
	'cover',
	'mashup',
	're-recorded',
	'rerecorded',
	'sped up',
	'slowed',
	'reverb',
] as const;

// --- Text normalization ---------------------------------------------------

/** Lowercase, strip diacritics and punctuation, collapse whitespace. */
export function normalize(text: string): string {
	return text
		.toLowerCase()
		.normalize('NFD')
		.replace(/[̀-ͯ]/g, '') // strip combining diacritical marks
		.replace(/[^a-z0-9 ]+/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

/**
 * Strip trailing/parenthetical qualifiers (e.g. "(Remastered 2011)",
 * "- Live", "feat. X") so two pressings of the same song compare equal.
 */
export function coreTitle(name: string): string {
	const withoutParens = name.replace(/[([{].*?[)\]}]/g, ' ');
	const withoutDash = withoutParens.replace(/\s[-–—]\s.*$/, ' ');
	const withoutFeat = withoutDash.replace(/\bfeat\.?\b.*$/i, ' ');
	return normalize(withoutFeat);
}

function tokens(text: string): Set<string> {
	return new Set(normalize(text).split(' ').filter(Boolean));
}

/** Jaccard similarity over word tokens; 1.0 for identical token sets. */
export function tokenSimilarity(a: string, b: string): number {
	const setA = tokens(a);
	const setB = tokens(b);
	if (setA.size === 0 && setB.size === 0) return 1;
	if (setA.size === 0 || setB.size === 0) return 0;
	let intersection = 0;
	for (const t of setA) if (setB.has(t)) intersection += 1;
	const union = setA.size + setB.size - intersection;
	return intersection / union;
}

/** Variant tokens present in `name` (normalized substring match). */
function variantTokens(name: string): Set<string> {
	const norm = normalize(name);
	const found = new Set<string>();
	for (const token of VARIANT_TOKENS) {
		if (norm.includes(normalize(token))) found.add(token);
	}
	return found;
}

/**
 * A variant mismatch exists when the candidate introduces a recording-changing
 * qualifier the original did not have (e.g. original studio -> candidate live).
 */
export function hasVariantMismatch(original: SpotifyTrack, candidate: SpotifyTrack): boolean {
	const originalVariants = variantTokens(original.name);
	const candidateVariants = variantTokens(candidate.name);
	for (const v of candidateVariants) {
		if (!originalVariants.has(v)) return true;
	}
	return false;
}

// --- Sub-scores -----------------------------------------------------------

/** Fraction of the original's artists also credited on the candidate. */
export function artistScore(original: SpotifyTrack, candidate: SpotifyTrack): number {
	const originalArtists = original.artists.map((a) => normalize(a.name));
	if (originalArtists.length === 0) return 0;
	const candidateArtists = new Set(candidate.artists.map((a) => normalize(a.name)));
	const matched = originalArtists.filter((a) => candidateArtists.has(a)).length;
	return matched / originalArtists.length;
}

/** Title similarity using the core (qualifier-stripped) titles. */
export function titleScore(original: SpotifyTrack, candidate: SpotifyTrack): number {
	const a = coreTitle(original.name);
	const b = coreTitle(candidate.name);
	if (a && a === b) return 1;
	return tokenSimilarity(a, b);
}

/** 1.0 within DURATION_EXACT_MS, decaying linearly to 0 at the tolerance. */
export function durationScore(original: SpotifyTrack, candidate: SpotifyTrack): number {
	const delta = Math.abs(original.duration_ms - candidate.duration_ms);
	if (delta <= DURATION_EXACT_MS) return 1;
	if (delta >= DURATION_TOLERANCE_MS) return 0;
	return 1 - (delta - DURATION_EXACT_MS) / (DURATION_TOLERANCE_MS - DURATION_EXACT_MS);
}

/** Album-name similarity (a bonus signal: same release => same pressing). */
export function albumScore(original: SpotifyTrack, candidate: SpotifyTrack): number {
	return tokenSimilarity(original.album?.name ?? '', candidate.album?.name ?? '');
}

// --- Composite scoring ----------------------------------------------------

/** Score a single candidate against the original, with explanatory reasons. */
export function scoreCandidate(original: SpotifyTrack, candidate: SpotifyTrack): ScoredCandidate {
	const artist = artistScore(original, candidate);
	const title = titleScore(original, candidate);
	const duration = durationScore(original, candidate);
	const album = albumScore(original, candidate);

	let score =
		WEIGHTS.artist * artist +
		WEIGHTS.title * title +
		WEIGHTS.duration * duration +
		WEIGHTS.album * album;

	const reasons: string[] = [
		`artist ${(artist * 100).toFixed(0)}%`,
		`title ${(title * 100).toFixed(0)}%`,
		`duration ${(duration * 100).toFixed(0)}%`,
		`album ${(album * 100).toFixed(0)}%`,
	];

	if (hasVariantMismatch(original, candidate)) {
		// Demote out of auto-apply (the `!mismatch` guard in classifyConfidence
		// already blocks 'high'), but keep a strong match in the review bucket so
		// live/remix/etc. versions are surfaced for the user rather than dropped.
		score *= 0.7;
		reasons.push('variant mismatch (live/remix/etc.)');
	}

	return { track: candidate, score, reasons };
}

/**
 * Pick the best playable replacement from `candidates` and classify confidence.
 *
 * @param original   The grayed-out track being replaced.
 * @param candidates Search results (may include the original / unplayable ones).
 * @param source     Which search tier produced these candidates.
 * @param byIsrc     When true (ISRC tier with an exact recording match), a
 *                   playable result is treated as high-confidence outright.
 */
export function chooseBestMatch(
	original: SpotifyTrack,
	candidates: SpotifyTrack[],
	source: MatchSource,
	byIsrc = false,
): MatchResult {
	const playable = candidates.filter(
		(c) => c.is_playable !== false && c.id !== original.id,
	);

	if (playable.length === 0) {
		return { confidence: 'none', source, best: null, alternatives: [] };
	}

	if (byIsrc) {
		// Same ISRC + playable = the same recording. Prefer the most popular.
		const ranked = [...playable].sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0));
		const best: ScoredCandidate = {
			track: ranked[0]!,
			score: 1,
			reasons: ['exact ISRC match'],
		};
		return {
			confidence: 'high',
			source,
			best,
			alternatives: ranked.slice(1).map((t) => ({ track: t, score: 1, reasons: ['ISRC match'] })),
		};
	}

	const scored = playable
		.map((c) => scoreCandidate(original, c))
		.sort((a, b) => b.score - a.score || (b.track.popularity ?? 0) - (a.track.popularity ?? 0));

	const best = scored[0]!;
	const confidence = classifyConfidence(original, best);

	return {
		confidence,
		source,
		best: confidence === 'none' ? null : best,
		alternatives: scored.slice(1, 4),
	};
}

/** Map a best-scored candidate to a confidence bucket. */
export function classifyConfidence(original: SpotifyTrack, best: ScoredCandidate): Confidence {
	const primaryArtistMatches = artistScore(original, best.track) > 0;
	const mismatch = hasVariantMismatch(original, best.track);

	if (best.score >= HIGH_THRESHOLD && primaryArtistMatches && !mismatch) {
		return 'high';
	}
	if (best.score >= REVIEW_THRESHOLD) {
		return 'review';
	}
	return 'none';
}
