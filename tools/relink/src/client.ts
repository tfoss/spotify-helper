/**
 * Spotify Web API client for the relink tool.
 *
 * Mirrors `apps/web/src/lib/spotify/client.ts` (401 refresh + 429 backoff) and
 * adds the search and playlist-write endpoints the relink workflow needs.
 */

import type {
	SpotifyPaginated,
	SpotifyPlaylist,
	SpotifyPlaylistTrack,
	SpotifySearchResult,
	SpotifyTrack,
	SpotifyUser,
} from '@spotify-helper/relink-core';
import type { TokenProvider } from './auth.ts';

const BASE_URL = 'https://api.spotify.com/v1';

/** Spotify caps these batch endpoints at 100 items per request. */
const MAX_ITEMS_PER_REQUEST = 100;

/** Fields requested for playlist tracks — keeps payloads small and explicit. */
const TRACK_FIELDS =
	'items(added_at,is_local,track(id,uri,name,is_playable,is_local,duration_ms,popularity,' +
	'external_ids,restrictions,linked_from(id,uri),artists(id,name),album(name,release_date))),' +
	'next,total,limit,offset';

export class SpotifyClient {
	constructor(private readonly tokens: TokenProvider) {}

	private async request<T>(
		endpoint: string,
		options: RequestInit = {},
		retry = true,
	): Promise<T> {
		const token = await this.tokens.get();
		const res = await fetch(`${BASE_URL}${endpoint}`, {
			...options,
			headers: {
				'Content-Type': 'application/json',
				Authorization: `Bearer ${token}`,
				...((options.headers as Record<string, string>) ?? {}),
			},
		});

		if (res.status === 401 && retry) {
			await this.tokens.forceRefresh();
			return this.request<T>(endpoint, options, false);
		}

		if (res.status === 429) {
			const retryAfter = parseInt(res.headers.get('Retry-After') ?? '1', 10);
			await new Promise((r) => setTimeout(r, (retryAfter + 1) * 1000));
			return this.request<T>(endpoint, options, retry);
		}

		if (!res.ok) {
			throw new Error(`Spotify API ${options.method ?? 'GET'} ${endpoint} -> ${res.status}: ${await res.text()}`);
		}

		// Some write endpoints return 200 with an empty body.
		const text = await res.text();
		return (text ? JSON.parse(text) : {}) as T;
	}

	getCurrentUser(): Promise<SpotifyUser> {
		return this.request<SpotifyUser>('/me');
	}

	async getAllUserPlaylists(): Promise<SpotifyPlaylist[]> {
		const playlists: SpotifyPlaylist[] = [];
		let offset = 0;
		while (true) {
			const page = await this.request<SpotifyPaginated<SpotifyPlaylist>>(
				`/me/playlists?limit=50&offset=${offset}`,
			);
			playlists.push(...page.items);
			if (page.next === null || playlists.length >= page.total) break;
			offset += 50;
		}
		return playlists;
	}

	getPlaylist(playlistId: string): Promise<SpotifyPlaylist> {
		return this.request<SpotifyPlaylist>(
			`/playlists/${playlistId}?fields=id,name,owner(id,display_name),snapshot_id,public,collaborative,images,tracks(total)`,
		);
	}

	/**
	 * Fetch every track in a playlist, with `market` set so the API reports
	 * `is_playable` (required to detect grayed-out tracks).
	 */
	async getAllPlaylistTracks(
		playlistId: string,
		market: string,
	): Promise<SpotifyPlaylistTrack[]> {
		const tracks: SpotifyPlaylistTrack[] = [];
		let offset = 0;
		const fields = encodeURIComponent(TRACK_FIELDS);
		while (true) {
			const page = await this.request<SpotifyPaginated<SpotifyPlaylistTrack>>(
				`/playlists/${playlistId}/tracks?limit=100&offset=${offset}&market=${market}&additional_types=track&fields=${fields}`,
			);
			tracks.push(...page.items);
			if (page.next === null || tracks.length >= page.total) break;
			offset += 100;
		}
		return tracks;
	}

	/**
	 * Search for tracks. `market` ensures `is_playable` is populated so callers
	 * can filter to versions that will actually play.
	 */
	async searchTracks(query: string, market: string, limit = 20): Promise<SpotifyTrack[]> {
		const params = new URLSearchParams({
			q: query,
			type: 'track',
			market,
			limit: String(limit),
		});
		const result = await this.request<SpotifySearchResult>(`/search?${params.toString()}`);
		return result.tracks?.items ?? [];
	}

	createPlaylist(
		userId: string,
		name: string,
		options: { description?: string; isPublic?: boolean } = {},
	): Promise<SpotifyPlaylist> {
		return this.request<SpotifyPlaylist>(`/users/${userId}/playlists`, {
			method: 'POST',
			body: JSON.stringify({
				name,
				description: options.description ?? '',
				public: options.isPublic ?? false,
			}),
		});
	}

	/** Append track URIs to a playlist, batched at 100 per request. */
	async addTracks(playlistId: string, uris: string[]): Promise<void> {
		for (let i = 0; i < uris.length; i += MAX_ITEMS_PER_REQUEST) {
			const batch = uris.slice(i, i + MAX_ITEMS_PER_REQUEST);
			await this.request(`/playlists/${playlistId}/tracks`, {
				method: 'POST',
				body: JSON.stringify({ uris: batch }),
			});
		}
	}

	/**
	 * Replace a playlist's entire contents with `uris`, preserving order.
	 * The first PUT replaces (and truncates) the playlist; subsequent batches
	 * are appended via POST. Used for in-place relinking.
	 */
	async replaceTracks(playlistId: string, uris: string[]): Promise<void> {
		const first = uris.slice(0, MAX_ITEMS_PER_REQUEST);
		await this.request(`/playlists/${playlistId}/tracks`, {
			method: 'PUT',
			body: JSON.stringify({ uris: first }),
		});
		if (uris.length > MAX_ITEMS_PER_REQUEST) {
			await this.addTracks(playlistId, uris.slice(MAX_ITEMS_PER_REQUEST));
		}
	}
}
