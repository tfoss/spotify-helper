/**
 * Browser-side Spotify client for the "fix grayed tracks" feature.
 *
 * Self-contained (mirrors `tools/relink/src/client.ts`) so it returns
 * `@spotify-helper/relink-core` types and satisfies that package's
 * `RelinkReadClient` / `RelinkWriteClient` interfaces directly. Kept separate
 * from `$lib/spotify/client.ts` so the existing sync/analytics code is untouched.
 */

import type {
	RelinkReadClient,
	RelinkWriteClient,
	SpotifyPaginated,
	SpotifyPlaylist,
	SpotifyPlaylistTrack,
	SpotifySearchResult,
	SpotifyTrack,
	SpotifyUser,
} from '@spotify-helper/relink-core';

const BASE_URL = 'https://api.spotify.com/v1';
const MAX_ITEMS_PER_REQUEST = 100;

/** Explicit field selection for playlist tracks — small payloads, includes is_playable. */
const TRACK_FIELDS =
	'items(added_at,is_local,track(id,uri,name,is_playable,is_local,duration_ms,popularity,' +
	'external_ids,restrictions,linked_from(id,uri),artists(id,name),album(name,release_date))),' +
	'next,total';

export class RelinkClient implements RelinkReadClient, RelinkWriteClient {
	constructor(
		private readonly getAccessToken: () => string | null,
		private readonly onTokenExpired: () => Promise<void>,
	) {}

	private async request<T>(endpoint: string, options: RequestInit = {}, retry = true): Promise<T> {
		const token = this.getAccessToken();
		const res = await fetch(`${BASE_URL}${endpoint}`, {
			...options,
			headers: {
				'Content-Type': 'application/json',
				...(token ? { Authorization: `Bearer ${token}` } : {}),
				...((options.headers as Record<string, string>) ?? {}),
			},
		});

		if (res.status === 401 && retry) {
			await this.onTokenExpired();
			return this.request<T>(endpoint, options, false);
		}
		if (res.status === 429) {
			const retryAfter = parseInt(res.headers.get('Retry-After') ?? '1', 10);
			await new Promise((r) => setTimeout(r, (retryAfter + 1) * 1000));
			return this.request<T>(endpoint, options, retry);
		}
		if (!res.ok) {
			throw new Error(`Spotify API ${options.method ?? 'GET'} ${endpoint} -> ${res.status}`);
		}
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

	getPlaylist(playlistId: string): Promise<{ name: string }> {
		return this.request<{ name: string }>(`/playlists/${playlistId}?fields=name`);
	}

	async getAllPlaylistTracks(playlistId: string, market: string): Promise<SpotifyPlaylistTrack[]> {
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

	async searchTracks(query: string, market: string, limit = 20): Promise<SpotifyTrack[]> {
		const params = new URLSearchParams({ q: query, type: 'track', market, limit: String(limit) });
		const result = await this.request<SpotifySearchResult>(`/search?${params.toString()}`);
		return result.tracks?.items ?? [];
	}

	createPlaylist(
		userId: string,
		name: string,
		options: { description?: string; isPublic?: boolean } = {},
	): Promise<{ id: string }> {
		return this.request<{ id: string }>(`/users/${userId}/playlists`, {
			method: 'POST',
			body: JSON.stringify({
				name,
				description: options.description ?? '',
				public: options.isPublic ?? false,
			}),
		});
	}

	async addTracks(playlistId: string, uris: string[]): Promise<void> {
		for (let i = 0; i < uris.length; i += MAX_ITEMS_PER_REQUEST) {
			await this.request(`/playlists/${playlistId}/tracks`, {
				method: 'POST',
				body: JSON.stringify({ uris: uris.slice(i, i + MAX_ITEMS_PER_REQUEST) }),
			});
		}
	}

	async replaceTracks(playlistId: string, uris: string[]): Promise<void> {
		await this.request(`/playlists/${playlistId}/tracks`, {
			method: 'PUT',
			body: JSON.stringify({ uris: uris.slice(0, MAX_ITEMS_PER_REQUEST) }),
		});
		if (uris.length > MAX_ITEMS_PER_REQUEST) {
			await this.addTracks(playlistId, uris.slice(MAX_ITEMS_PER_REQUEST));
		}
	}
}
