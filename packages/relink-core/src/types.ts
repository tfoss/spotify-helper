/**
 * Spotify Web API types used by the relink tool.
 *
 * These mirror `apps/web/src/lib/spotify/types.ts` but add the playability
 * fields that the API only returns when a `market` parameter is supplied
 * (`is_playable`, `restrictions`, `linked_from`) plus `uri` and
 * `external_ids.isrc`, which the relink logic depends on.
 */

export interface SpotifyImage {
	url: string;
	height: number | null;
	width: number | null;
}

export interface SpotifyUser {
	id: string;
	display_name: string | null;
	/** ISO 3166-1 alpha-2 country code; drives the `market` for relinking. */
	country?: string;
}

export interface SpotifyArtist {
	id: string;
	name: string;
}

export interface SpotifyAlbum {
	name: string;
	release_date?: string;
}

export interface SpotifyExternalIds {
	isrc?: string;
}

/** Why a track is not playable in the requested market. */
export interface SpotifyRestrictions {
	reason?: 'market' | 'product' | 'explicit' | string;
}

/** Present when Spotify relinked this track to a different one. */
export interface SpotifyLinkedFrom {
	id: string;
	uri: string;
}

export interface SpotifyTrack {
	id: string;
	uri: string;
	name: string;
	artists: SpotifyArtist[];
	album: SpotifyAlbum;
	duration_ms: number;
	popularity?: number;
	/** Only present when the request included a `market` parameter. */
	is_playable?: boolean;
	is_local?: boolean;
	external_ids?: SpotifyExternalIds;
	restrictions?: SpotifyRestrictions;
	linked_from?: SpotifyLinkedFrom;
}

export interface SpotifyPlaylistTrack {
	added_at: string | null;
	is_local?: boolean;
	/** Null when the track has been fully removed from the catalog. */
	track: SpotifyTrack | null;
}

export interface SpotifyPlaylist {
	id: string;
	name: string;
	owner: { id: string; display_name: string | null };
	snapshot_id: string;
	public: boolean | null;
	collaborative: boolean;
	images: SpotifyImage[];
	tracks: { total: number };
}

export interface SpotifyPaginated<T> {
	items: T[];
	total: number;
	limit: number;
	offset: number;
	next: string | null;
	previous: string | null;
}

export interface SpotifySearchResult {
	tracks: SpotifyPaginated<SpotifyTrack>;
}

/** Cached OAuth credentials persisted between runs. */
export interface TokenCache {
	access_token: string;
	refresh_token: string;
	/** Epoch milliseconds at which `access_token` expires. */
	expires_at: number;
	scope: string;
}

/**
 * Minimal read surface the orchestrator needs. Both the CLI and the web
 * `SpotifyClient` satisfy this structurally, so neither is coupled to core.
 */
export interface RelinkReadClient {
	getPlaylist(playlistId: string): Promise<{ name: string }>;
	getAllPlaylistTracks(playlistId: string, market: string): Promise<SpotifyPlaylistTrack[]>;
	searchTracks(query: string, market: string, limit?: number): Promise<SpotifyTrack[]>;
}

/** Minimal write surface needed to apply a plan to Spotify. */
export interface RelinkWriteClient {
	createPlaylist(
		userId: string,
		name: string,
		options?: { description?: string; isPublic?: boolean },
	): Promise<{ id: string }>;
	addTracks(playlistId: string, uris: string[]): Promise<void>;
	replaceTracks(playlistId: string, uris: string[]): Promise<void>;
}
