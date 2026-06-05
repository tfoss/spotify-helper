/**
 * Spotify API scopes required by the application.
 */
export const REQUIRED_SCOPES = [
	'user-read-private',
	'user-read-email',
	'playlist-read-private',
	'playlist-read-collaborative',
	'user-top-read',
	'user-read-recently-played',
	// Needed by the "fix grayed tracks" feature to create/modify playlists.
	'playlist-modify-private',
	'playlist-modify-public'
] as const;

export type SpotifyScope = (typeof REQUIRED_SCOPES)[number];

/**
 * Scopes required specifically to write playlists. Used to detect when an
 * existing session predates the modify scopes and needs re-consent.
 */
export const MODIFY_SCOPES = ['playlist-modify-private', 'playlist-modify-public'] as const;

/**
 * Whether a space-separated granted-scope string includes the playlist-modify
 * scopes. Returns false when scopes are unknown (null) — callers should treat
 * that as "not yet confirmed".
 */
export function hasModifyScopes(grantedScopes: string | null): boolean {
	if (!grantedScopes) return false;
	const granted = new Set(grantedScopes.split(' '));
	return MODIFY_SCOPES.every((scope) => granted.has(scope));
}
