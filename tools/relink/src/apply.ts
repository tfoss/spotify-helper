/**
 * Apply a relink plan to Spotify — either by creating a new "(fixed)" playlist
 * (the safe default) or by replacing the original playlist's contents in place.
 *
 * `selectReplacements` decides which relinks are written: by default only
 * 'high'-confidence matches, plus any URIs the user explicitly approved.
 */

import type { SpotifyClient } from './client.ts';
import type { PlaylistPlan, RelinkEntry } from './relink.ts';

export interface SelectOptions {
	/** Include matches Spotify scored as 'review' (default false). */
	includeReview?: boolean;
	/** Replacement track URIs the user explicitly approved (overrides bucket). */
	approvedUris?: Set<string>;
}

/** Should this relink be written, given the selection policy? */
export function isSelected(entry: RelinkEntry, options: SelectOptions): boolean {
	const best = entry.match.best;
	if (!best) return false;
	if (options.approvedUris?.has(best.track.uri)) return true;
	if (entry.match.confidence === 'high') return true;
	if (entry.match.confidence === 'review' && options.includeReview) return true;
	return false;
}

/**
 * Compute the final ordered URI list for the playlist, substituting selected
 * replacements at their original positions. Entries with no replacement (or an
 * unselected one) keep their original URI; removed entries are dropped.
 */
export function buildFinalUris(plan: PlaylistPlan, options: SelectOptions): string[] {
	const replacementByPosition = new Map<number, string>();
	for (const entry of plan.relinks) {
		if (isSelected(entry, options) && entry.match.best) {
			replacementByPosition.set(entry.position, entry.match.best.track.uri);
		}
	}

	const uris: string[] = [];
	plan.originalUris.forEach((uri, position) => {
		const replacement = replacementByPosition.get(position);
		if (replacement) {
			uris.push(replacement);
		} else if (uri) {
			uris.push(uri);
		}
		// null (removed) entries are skipped.
	});
	return uris;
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
}

/** Create a new "<name> (fixed)" playlist with replacements applied. */
export async function applyAsNewPlaylist(
	client: SpotifyClient,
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
	};
}

/** Replace the original playlist's contents in place. Destructive. */
export async function applyInPlace(
	client: SpotifyClient,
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
	};
}
