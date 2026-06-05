/**
 * Environment / configuration loading for the relink tool.
 *
 * Reads the repo-root `.env` (the same file the web app and worker use) so the
 * tool shares the Spotify client ID and registered redirect URI. No secrets are
 * required — auth uses PKCE.
 */

import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadDotenv } from 'dotenv';

const HERE = dirname(fileURLToPath(import.meta.url));
/** Repo root is three levels up from tools/relink/src. */
export const REPO_ROOT = resolve(HERE, '..', '..', '..');

export interface RelinkConfig {
	clientId: string;
	/** Loopback redirect URI registered in the Spotify dashboard. */
	redirectUri: string;
}

/**
 * Load and validate configuration from the repo-root `.env`.
 *
 * @throws if `PUBLIC_SPOTIFY_CLIENT_ID` is missing.
 */
export function loadConfig(): RelinkConfig {
	const envPath = resolve(REPO_ROOT, '.env');
	if (existsSync(envPath)) {
		loadDotenv({ path: envPath });
	}

	const clientId = process.env.PUBLIC_SPOTIFY_CLIENT_ID;
	if (!clientId) {
		throw new Error(
			`PUBLIC_SPOTIFY_CLIENT_ID not found. Expected it in ${envPath}.`,
		);
	}

	const redirectUri =
		process.env.SPOTIFY_REDIRECT_URI_LOCAL ?? 'http://127.0.0.1:5174/auth/callback';

	return { clientId, redirectUri };
}

/** Absolute path to the token cache file (gitignored). */
export const TOKEN_CACHE_PATH = resolve(HERE, '..', '.token.json');

/** Absolute path to the reports directory (gitignored). */
export const REPORTS_DIR = resolve(HERE, '..', 'reports');
