/**
 * Web-side orchestration for the "fix grayed tracks" feature: scanning
 * playlists and turning per-track UI selections into the approved-URI sets that
 * `@spotify-helper/relink-core` applies. The scoring/matching itself lives in
 * the shared core package; this module only wires it to the browser client and
 * the review UI's selection state.
 */

import {
	buildPlaylistPlan,
	type ClassifiedEntry,
	type PlaylistPlan,
	type RelinkEntry,
	type RelinkEvent,
} from '@spotify-helper/relink-core';
import type { RelinkClient } from './client';

export interface ScanProgress {
	/** 1-based index of the playlist currently being scanned. */
	index: number;
	count: number;
	name: string;
	/** Tracks checked so far within the current playlist. */
	done: number;
	/** Total tracks to fix within the current playlist. */
	total: number;
}

/** Scan each playlist in turn, reporting progress, and collect the plans. */
export async function scanPlaylists(
	client: RelinkClient,
	playlistIds: string[],
	ownerId: string,
	market: string,
	options: { includeLocal?: boolean; onProgress?: (p: ScanProgress) => void } = {},
): Promise<PlaylistPlan[]> {
	const plans: PlaylistPlan[] = [];
	for (const [i, id] of playlistIds.entries()) {
		let name = id;
		let done = 0;
		let total = 0;
		const report = () =>
			options.onProgress?.({ index: i + 1, count: playlistIds.length, name, done, total });

		const plan = await buildPlaylistPlan(client, id, ownerId, market, {
			includeLocal: options.includeLocal,
			onEvent: (event: RelinkEvent) => {
				if (event.type === 'start') name = event.name;
				else if (event.type === 'fetched') total = event.toFix;
				else if (event.type === 'match') done = event.done;
				report();
			},
		});
		plans.push(plan);
	}
	return plans;
}

/** Stable key for a single relink entry within a plan. */
export function relinkKey(playlistId: string, position: number): string {
	return `${playlistId}:${position}`;
}

/** A selection maps each relink key to a chosen replacement URI, or null to skip. */
export type Selections = Record<string, string | null>;

/**
 * Initial review selections: high-confidence matches are pre-selected to their
 * best replacement; everything else (review / local / no-match) starts skipped.
 */
export function defaultSelections(plans: PlaylistPlan[]): Selections {
	const selections: Selections = {};
	for (const plan of plans) {
		for (const entry of plan.relinks) {
			const key = relinkKey(plan.playlistId, entry.position);
			selections[key] =
				entry.match.confidence === 'high' && entry.match.best
					? entry.match.best.track.uri
					: null;
		}
	}
	return selections;
}

/** The set of approved replacement URIs for one plan, from current selections. */
export function approvedUrisFor(plan: PlaylistPlan, selections: Selections): Set<string> {
	const set = new Set<string>();
	for (const entry of plan.relinks) {
		const chosen = selections[relinkKey(plan.playlistId, entry.position)];
		if (chosen) set.add(chosen);
	}
	return set;
}

/** Total number of selected (approved) replacements across all plans. */
export function totalSelected(plans: PlaylistPlan[], selections: Selections): number {
	return plans.reduce((sum, plan) => sum + approvedUrisFor(plan, selections).size, 0);
}

/** Candidate replacement options for a relink entry (best first, then alternatives). */
export function candidatesFor(entry: RelinkEntry): { uri: string; label: string }[] {
	const options: { uri: string; label: string }[] = [];
	const label = (t: { name: string; artists: { name: string }[] }) =>
		`${t.name} — ${t.artists.map((a) => a.name).join(', ')}`;
	if (entry.match.best) options.push({ uri: entry.match.best.track.uri, label: label(entry.match.best.track) });
	for (const alt of entry.match.alternatives) {
		options.push({ uri: alt.track.uri, label: label(alt.track) });
	}
	return options;
}

/**
 * Convert a `spotify:track:<id>` URI to an open.spotify.com URL for previewing.
 * Returns null for non-catalog URIs (e.g. `spotify:local:…`), which have no page.
 */
export function spotifyTrackUrl(uri: string): string | null {
	const match = /^spotify:track:([A-Za-z0-9]+)$/.exec(uri);
	return match ? `https://open.spotify.com/track/${match[1]}` : null;
}

/**
 * Tracks that will be omitted from the output, given current selections —
 * mirrors what `buildFinalUris` drops. Local files and removed tracks cannot be
 * re-added via the Spotify Web API, so a track is omitted only if it's local or
 * removed AND the user hasn't chosen a (catalog) replacement for it.
 */
export function omittedTracks(
	plan: PlaylistPlan,
	selections: Selections,
): { local: ClassifiedEntry[]; removed: number } {
	const approved = approvedUrisFor(plan, selections);
	const replacedPositions = new Set(
		plan.relinks
			.filter((r) => r.match.best && approved.has(r.match.best.track.uri))
			.map((r) => r.position),
	);
	const local = plan.entries.filter(
		(e) => e.status === 'local' && !replacedPositions.has(e.position),
	);
	const removed = plan.entries.filter((e) => e.status === 'removed').length;
	return { local, removed };
}
