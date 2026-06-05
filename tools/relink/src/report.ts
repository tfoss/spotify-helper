/**
 * Render a relink plan into buckets and human/machine-readable reports.
 *
 *   ✅ auto    — high-confidence (ISRC or strong score), applied with --apply
 *   ⚠️  review  — plausible but uncertain; listed with alternatives to approve
 *   ❌ unfixable — no playable replacement found, local files, removed tracks
 */

import type { PlaylistPlan, RelinkEntry } from './relink.ts';

export interface ReportBuckets {
	auto: RelinkEntry[];
	review: RelinkEntry[];
	/** Grayed tracks with no acceptable replacement. */
	noMatch: RelinkEntry[];
}

/** Split a plan's relinks into confidence buckets. */
export function bucketRelinks(plan: PlaylistPlan): ReportBuckets {
	const auto: RelinkEntry[] = [];
	const review: RelinkEntry[] = [];
	const noMatch: RelinkEntry[] = [];
	for (const entry of plan.relinks) {
		if (entry.match.confidence === 'high') auto.push(entry);
		else if (entry.match.confidence === 'review') review.push(entry);
		else noMatch.push(entry);
	}
	return { auto, review, noMatch };
}

function trackLabel(name: string, artists: { name: string }[]): string {
	return `${name} — ${artists.map((a) => a.name).join(', ')}`;
}

/** Label for an original track, tagged when it is a local file. */
function originalLabel(e: RelinkEntry): string {
	const tag = e.kind === 'local' ? ' [local]' : '';
	return `${trackLabel(e.original.name, e.original.artists)}${tag}`;
}

/** Build a plain-text summary of a plan for console output. */
export function renderPlanText(plan: PlaylistPlan): string {
	const { auto, review, noMatch } = bucketRelinks(plan);
	const lines: string[] = [];
	lines.push(`\n📋 ${plan.playlistName}  (${plan.totalTracks} tracks, market ${plan.market})`);
	lines.push(
		`   grayed: ${plan.counts.grayed}  •  local: ${plan.counts.local}  •  removed: ${plan.counts.removed}`,
	);
	const scannedLocal = plan.relinks.some((e) => e.kind === 'local');
	if (plan.counts.local > 0 && !scannedLocal) {
		lines.push('   (local files present — pass --include-local to try replacing them)');
	}

	if (auto.length) {
		lines.push(`\n  ✅ Auto-replace (${auto.length}):`);
		for (const e of auto) {
			lines.push(`     - ${originalLabel(e)}`);
			if (e.match.best) {
				lines.push(
					`         → ${trackLabel(e.match.best.track.name, e.match.best.track.artists)}  [${e.match.source}]`,
				);
			}
		}
	}

	if (review.length) {
		lines.push(`\n  ⚠️  Needs review (${review.length}):`);
		for (const e of review) {
			lines.push(`     - ${originalLabel(e)}`);
			if (e.match.best) {
				lines.push(
					`         → ${trackLabel(e.match.best.track.name, e.match.best.track.artists)}`,
				);
				lines.push(`           ${e.match.best.reasons.join(', ')}`);
				lines.push(`           approve with: --approve ${e.match.best.track.uri}`);
			}
			for (const alt of e.match.alternatives) {
				lines.push(
					`         alt: ${trackLabel(alt.track.name, alt.track.artists)}  (${alt.track.uri})`,
				);
			}
		}
	}

	if (noMatch.length) {
		lines.push(`\n  ❌ No replacement found (${noMatch.length}):`);
		for (const e of noMatch) {
			lines.push(`     - ${originalLabel(e)}`);
		}
	}

	if (!auto.length && !review.length && !noMatch.length) {
		lines.push('\n  ✨ No grayed-out tracks — nothing to do.');
	}

	return lines.join('\n');
}

/** Serializable form of a plan, written to the timestamped report file. */
export function toReportJson(plan: PlaylistPlan): unknown {
	const { auto, review, noMatch } = bucketRelinks(plan);
	const serialize = (e: RelinkEntry) => ({
		position: e.position,
		kind: e.kind,
		original: {
			uri: e.original.uri,
			name: e.original.name,
			artists: e.original.artists.map((a) => a.name),
			album: e.original.album?.name,
			isrc: e.original.external_ids?.isrc,
		},
		confidence: e.match.confidence,
		source: e.match.source,
		replacement: e.match.best && {
			uri: e.match.best.track.uri,
			name: e.match.best.track.name,
			artists: e.match.best.track.artists.map((a) => a.name),
			score: Number(e.match.best.score.toFixed(3)),
			reasons: e.match.best.reasons,
		},
		alternatives: e.match.alternatives.map((a) => ({
			uri: a.track.uri,
			name: a.track.name,
			artists: a.track.artists.map((ar) => ar.name),
			score: Number(a.score.toFixed(3)),
		})),
	});

	return {
		playlistId: plan.playlistId,
		playlistName: plan.playlistName,
		market: plan.market,
		totalTracks: plan.totalTracks,
		counts: plan.counts,
		auto: auto.map(serialize),
		review: review.map(serialize),
		noMatch: noMatch.map(serialize),
	};
}
