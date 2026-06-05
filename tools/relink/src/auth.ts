/**
 * Self-contained OAuth (Authorization Code + PKCE) for the relink tool.
 *
 * No client secret is required: the tool authenticates as a public PKCE client
 * using the same client ID as the web app. On first run it opens a browser,
 * captures the redirect on a loopback HTTP server, and exchanges the code for
 * tokens directly with accounts.spotify.com. Tokens are cached to `.token.json`
 * and refreshed automatically on later runs.
 */

import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { URL } from 'node:url';
import type { TokenCache } from '@spotify-helper/relink-core';
import type { RelinkConfig } from './env.ts';
import { TOKEN_CACHE_PATH } from './env.ts';

const TOKEN_URL = 'https://accounts.spotify.com/api/token';
const AUTHORIZE_URL = 'https://accounts.spotify.com/authorize';

/** Scopes required to read private playlists and write playlist contents. */
export const SCOPES = [
	'playlist-read-private',
	'playlist-read-collaborative',
	'playlist-modify-private',
	'playlist-modify-public',
] as const;

/** Refresh `access_token` this many ms before its real expiry. */
const EXPIRY_SKEW_MS = 60_000;

// --- PKCE helpers ---------------------------------------------------------

function base64Url(buf: Buffer): string {
	return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function generateVerifier(): string {
	return base64Url(randomBytes(64));
}

function challengeFor(verifier: string): string {
	return base64Url(createHash('sha256').update(verifier).digest());
}

// --- Token cache ----------------------------------------------------------

function readCache(): TokenCache | null {
	if (!existsSync(TOKEN_CACHE_PATH)) return null;
	try {
		return JSON.parse(readFileSync(TOKEN_CACHE_PATH, 'utf8')) as TokenCache;
	} catch {
		return null;
	}
}

function writeCache(cache: TokenCache): void {
	writeFileSync(TOKEN_CACHE_PATH, JSON.stringify(cache, null, 2), { mode: 0o600 });
}

interface SpotifyTokenResponse {
	access_token: string;
	refresh_token?: string;
	expires_in: number;
	scope: string;
}

function toCache(res: SpotifyTokenResponse, previousRefresh?: string): TokenCache {
	const refresh = res.refresh_token ?? previousRefresh;
	if (!refresh) throw new Error('Spotify did not return a refresh token.');
	return {
		access_token: res.access_token,
		refresh_token: refresh,
		expires_at: Date.now() + res.expires_in * 1000,
		scope: res.scope,
	};
}

/** True when the cached scopes cover every scope we need. */
function hasRequiredScopes(cache: TokenCache): boolean {
	const granted = new Set(cache.scope.split(' '));
	return SCOPES.every((s) => granted.has(s));
}

// --- Browser launch (best effort, cross-platform) -------------------------

function openBrowser(url: string): void {
	const cmd =
		process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start' : 'xdg-open';
	try {
		spawn(cmd, [url], { stdio: 'ignore', detached: true, shell: process.platform === 'win32' });
	} catch {
		// Ignore — the URL is also printed for manual opening.
	}
}

// --- Full interactive authorization ---------------------------------------

async function exchangeCode(
	config: RelinkConfig,
	code: string,
	verifier: string,
): Promise<TokenCache> {
	const body = new URLSearchParams({
		grant_type: 'authorization_code',
		code,
		redirect_uri: config.redirectUri,
		client_id: config.clientId,
		code_verifier: verifier,
	});
	const res = await fetch(TOKEN_URL, {
		method: 'POST',
		headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
		body,
	});
	if (!res.ok) {
		throw new Error(`Token exchange failed: ${res.status} ${await res.text()}`);
	}
	return toCache((await res.json()) as SpotifyTokenResponse);
}

/**
 * Run the interactive PKCE flow: open the browser, capture the loopback
 * redirect, validate state, and exchange the code for tokens.
 */
async function authorizeInteractive(config: RelinkConfig): Promise<TokenCache> {
	const verifier = generateVerifier();
	const state = base64Url(randomBytes(16));
	const redirect = new URL(config.redirectUri);
	const port = Number(redirect.port || 80);

	const authUrl = new URL(AUTHORIZE_URL);
	authUrl.search = new URLSearchParams({
		response_type: 'code',
		client_id: config.clientId,
		scope: SCOPES.join(' '),
		redirect_uri: config.redirectUri,
		state,
		code_challenge_method: 'S256',
		code_challenge: challengeFor(verifier),
	}).toString();

	const code = await new Promise<string>((resolvePromise, reject) => {
		const server = createServer((req, res) => {
			const reqUrl = new URL(req.url ?? '/', `http://${redirect.hostname}:${port}`);
			if (reqUrl.pathname !== redirect.pathname) {
				res.writeHead(404).end();
				return;
			}
			const returnedState = reqUrl.searchParams.get('state');
			const returnedCode = reqUrl.searchParams.get('code');
			const error = reqUrl.searchParams.get('error');

			res.writeHead(200, { 'Content-Type': 'text/html' });
			if (error || returnedState !== state || !returnedCode) {
				res.end('<h1>Authorization failed.</h1> You can close this tab.');
				server.close();
				reject(new Error(error ?? 'State mismatch or missing code.'));
				return;
			}
			res.end('<h1>Authorized.</h1> You can close this tab and return to the terminal.');
			server.close();
			resolvePromise(returnedCode);
		});
		server.on('error', reject);
		server.listen(port, redirect.hostname, () => {
			console.log('\nOpening Spotify authorization in your browser...');
			console.log(`If it does not open, visit:\n${authUrl.toString()}\n`);
			openBrowser(authUrl.toString());
		});
	});

	return exchangeCode(config, code, verifier);
}

// --- Refresh --------------------------------------------------------------

async function refresh(config: RelinkConfig, cache: TokenCache): Promise<TokenCache> {
	const body = new URLSearchParams({
		grant_type: 'refresh_token',
		refresh_token: cache.refresh_token,
		client_id: config.clientId,
	});
	const res = await fetch(TOKEN_URL, {
		method: 'POST',
		headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
		body,
	});
	if (!res.ok) {
		throw new Error(`Token refresh failed: ${res.status} ${await res.text()}`);
	}
	return toCache((await res.json()) as SpotifyTokenResponse, cache.refresh_token);
}

/**
 * A live access-token provider. `get()` returns a currently-valid token,
 * refreshing transparently; `forceRefresh()` is called by the API client on a
 * 401 to obtain a new token mid-run.
 */
export interface TokenProvider {
	get(): Promise<string>;
	forceRefresh(): Promise<string>;
}

/**
 * Obtain a {@link TokenProvider}, performing interactive authorization only
 * when there is no usable cached token with the required scopes.
 */
export async function createTokenProvider(config: RelinkConfig): Promise<TokenProvider> {
	let cache = readCache();

	if (!cache || !hasRequiredScopes(cache)) {
		if (cache && !hasRequiredScopes(cache)) {
			console.log('Cached token is missing playlist-modify scopes; re-authorizing...');
		}
		cache = await authorizeInteractive(config);
		writeCache(cache);
	}

	const ensureFresh = async (force: boolean): Promise<string> => {
		if (force || !cache || Date.now() >= cache.expires_at - EXPIRY_SKEW_MS) {
			cache = await refresh(config, cache!);
			writeCache(cache);
		}
		return cache!.access_token;
	};

	return {
		get: () => ensureFresh(false),
		forceRefresh: () => ensureFresh(true),
	};
}
