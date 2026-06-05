/**
 * Apply a relink plan to Spotify — either by creating a new "(fixed)" playlist
 * (the safe default) or by replacing the original playlist's contents in place.
 *
 * `selectReplacements` decides which relinks are written: by default only
 * 'high'-confidence matches, plus any URIs the user explicitly approved.
 */

import type { PlaylistPlan, RelinkEntry } from './relink';
import type { RelinkWriteClient } from './types';

export interface SelectOptions {
	/** Include matches Spotify scored as 'review' (default false). */
	includeReview?: boolean;
	/** Replacement track URIs the user explicitly approved (overrides bucket). */
	approvedUris?: Set<string>;
	/**
	 * Write ONLY the approved URIs, ignoring confidence buckets entirely. Lets a
	 * UI take full per-item control (including un-approving high-confidence
	 * matches). When set, `includeReview` is irrelevant.
	 */
	onlyApproved?: boolean;
}

/** Should this relink be written, given the selection policy? */
export function isSelected(entry: RelinkEntry, options: SelectOptions): boolean {
	const best = entry.match.best;
	if (!best) return false;
	if (options.onlyApproved) return options.approvedUris?.has(best.track.uri) ?? false;
	if (options.approvedUris?.has(best.track.uri)) return true;
	if (entry.match.confidence === 'high') return true;
	if (entry.match.confidence === 'review' && options.includeReview) return true;
	return false;
}

/** Selected replacement URIs keyed by their playlist position. */
function replacementsByPosition(plan: PlaylistPlan, options: SelectOptions): Map<number, string> {
	const map = new Map<number, string>();
	for (const entry of plan.relinks) {
		if (isSelected(entry, options) && entry.match.best) {
			map.set(entry.position, entry.match.best.track.uri);
		}
	}
	return map;
}

/**
 * Compute the final ordered URI list for the playlist, substituting selected
 * replacements at their original positions.
 *
 * Entries without a selected replacement keep their original catalog URI —
 * except local files (`spotify:local:…`), which the Web API cannot add and are
 * therefore dropped (see {@link droppedLocalCount}). Removed entries are dropped.
 */
export function buildFinalUris(plan: PlaylistPlan, options: SelectOptions): string[] {
	const replacementByPosition = replacementsByPosition(plan, options);
	const uris: string[] = [];
	for (const entry of plan.entries) {
		const replacement = replacementByPosition.get(entry.position);
		if (replacement) {
			uris.push(replacement);
			continue;
		}
		// Removed tracks and un-replaced local files cannot be re-added via the API.
		if (entry.status === 'removed' || entry.status === 'local') continue;
		if (entry.track?.uri) uris.push(entry.track.uri);
	}
	return uris;
}

/** Local files that will be dropped because they have no selected replacement. */
export function droppedLocalCount(plan: PlaylistPlan, options: SelectOptions): number {
	const replacementByPosition = replacementsByPosition(plan, options);
	return plan.entries.filter(
		(e) => e.status === 'local' && !replacementByPosition.has(e.position),
	).length;
}

/** Number of relinks that would actually be written under this policy. */
export function selectedCount(plan: PlaylistPlan, options: SelectOptions): number {
	return plan.relinks.filter((e) => isSelected(e, options)).length;
}

export interface ApplyResult {
	mode: 'new-playlist' | 'in-place';
	playlistId: string;
	playlistName: string;
	replaced: number;
	trackCount: number;
	/** Local files dropped because they had no selected replacement. */
	droppedLocals: number;
}

/** Create a new "<name> (fixed)" playlist with replacements applied. */
export async function applyAsNewPlaylist(
	client: RelinkWriteClient,
	plan: PlaylistPlan,
	options: SelectOptions,
): Promise<ApplyResult> {
	const uris = buildFinalUris(plan, options);
	const name = `${plan.playlistName} (fixed)`;
	const replaced = selectedCount(plan, options);
	const playlist = await client.createPlaylist(plan.ownerId, name, {
		description: `Relinked copy of "${plan.playlistName}" — ${replaced} grayed track(s) replaced.`,
		isPublic: false,
	});
	await client.addTracks(playlist.id, uris);
	return {
		mode: 'new-playlist',
		playlistId: playlist.id,
		playlistName: name,
		replaced,
		trackCount: uris.length,
		droppedLocals: droppedLocalCount(plan, options),
	};
}

/** Replace the original playlist's contents in place. Destructive. */
export async function applyInPlace(
	client: RelinkWriteClient,
	plan: PlaylistPlan,
	options: SelectOptions,
): Promise<ApplyResult> {
	const uris = buildFinalUris(plan, options);
	await client.replaceTracks(plan.playlistId, uris);
	return {
		mode: 'in-place',
		playlistId: plan.playlistId,
		playlistName: plan.playlistName,
		replaced: selectedCount(plan, options),
		trackCount: uris.length,
		droppedLocals: droppedLocalCount(plan, options),
	};
}
