/**
 * Analytics chart screenshot capture (sh-21v).
 *
 * Saves PNG screenshots of every chart in the Analytics view to
 * screenshots/plots/ for human review. Screenshots are regenerated on every
 * run (existing files are overwritten — no regression diffing here).
 *
 * Seeded Spotify API mocks ensure charts render with known data even without
 * a real Spotify account.
 */

import path from 'path';
import { test, type Page } from '@playwright/test';

// ---------------------------------------------------------------------------
// Seeded chart data (mirrors charts-visual.spec.ts for consistency)
// ---------------------------------------------------------------------------

const TOP_ARTISTS = [
	{ id: 'a01', name: 'Radiohead', popularity: 88, images: [] },
	{ id: 'a02', name: 'Portishead', popularity: 75, images: [] },
	{ id: 'a03', name: 'Beirut', popularity: 68, images: [] },
	{ id: 'a04', name: 'Nick Cave & the Bad Seeds', popularity: 66, images: [] },
	{ id: 'a05', name: 'Tom Waits', popularity: 64, images: [] },
	{ id: 'a06', name: 'Gorillaz', popularity: 85, images: [] },
	{ id: 'a07', name: 'Tame Impala', popularity: 84, images: [] },
	{ id: 'a08', name: 'David Bowie', popularity: 82, images: [] },
	{ id: 'a09', name: 'Fleetwood Mac', popularity: 80, images: [] },
	{ id: 'a10', name: 'Lana Del Rey', popularity: 83, images: [] },
	{ id: 'a11', name: 'Kendrick Lamar', popularity: 90, images: [] },
	{ id: 'a12', name: 'Daft Punk', popularity: 87, images: [] },
	{ id: 'a13', name: 'The Killers', popularity: 81, images: [] },
	{ id: 'a14', name: 'M83', popularity: 72, images: [] },
	{ id: 'a15', name: 'Childish Gambino', popularity: 79, images: [] },
	{ id: 'a16', name: 'Manchester Orchestra', popularity: 55, images: [] },
	{ id: 'a17', name: 'Lorde', popularity: 77, images: [] },
	{ id: 'a18', name: 'Yann Tiersen', popularity: 62, images: [] },
	{ id: 'a19', name: 'Franz Ferdinand', popularity: 67, images: [] },
	{ id: 'a20', name: 'Aretha Franklin', popularity: 78, images: [] },
];

const TOP_TRACKS = [
	{
		id: 'trk01',
		name: 'Paranoid Android',
		artists: [{ id: 'a01', name: 'Radiohead' }],
		album: { name: 'OK Computer', images: [] },
		popularity: 83,
	},
	{
		id: 'trk02',
		name: 'Glory Box',
		artists: [{ id: 'a02', name: 'Portishead' }],
		album: { name: 'Dummy', images: [] },
		popularity: 76,
	},
	{
		id: 'trk03',
		name: 'Nantes',
		artists: [{ id: 'a03', name: 'Beirut' }],
		album: { name: 'The Flying Club Cup', images: [] },
		popularity: 70,
	},
	{
		id: 'trk04',
		name: 'Feel Good Inc.',
		artists: [{ id: 'a06', name: 'Gorillaz' }],
		album: { name: 'Demon Days', images: [] },
		popularity: 84,
	},
	{
		id: 'trk05',
		name: 'Let It Happen',
		artists: [{ id: 'a07', name: 'Tame Impala' }],
		album: { name: 'Currents', images: [] },
		popularity: 82,
	},
	{
		id: 'trk06',
		name: 'Changes',
		artists: [{ id: 'a08', name: 'David Bowie' }],
		album: { name: 'Hunky Dory', images: [] },
		popularity: 75,
	},
	{
		id: 'trk07',
		name: 'Dreams',
		artists: [{ id: 'a09', name: 'Fleetwood Mac' }],
		album: { name: 'Rumours', images: [] },
		popularity: 86,
	},
	{
		id: 'trk08',
		name: 'Summertime Sadness',
		artists: [{ id: 'a10', name: 'Lana Del Rey' }],
		album: { name: 'Born to Die', images: [] },
		popularity: 82,
	},
	{
		id: 'trk09',
		name: 'Alright',
		artists: [{ id: 'a11', name: 'Kendrick Lamar' }],
		album: { name: 'To Pimp a Butterfly', images: [] },
		popularity: 83,
	},
	{
		id: 'trk10',
		name: 'Digital Love',
		artists: [{ id: 'a12', name: 'Daft Punk' }],
		album: { name: 'Discovery', images: [] },
		popularity: 84,
	},
	{
		id: 'trk11',
		name: 'Mr. Brightside',
		artists: [{ id: 'a13', name: 'The Killers' }],
		album: { name: 'Hot Fuss', images: [] },
		popularity: 88,
	},
	{
		id: 'trk12',
		name: 'Midnight City',
		artists: [{ id: 'a14', name: 'M83' }],
		album: { name: "Hurry Up, We're Dreaming", images: [] },
		popularity: 80,
	},
	{
		id: 'trk13',
		name: 'Redbone',
		artists: [{ id: 'a15', name: 'Childish Gambino' }],
		album: { name: 'Awaken, My Love!', images: [] },
		popularity: 85,
	},
	{
		id: 'trk14',
		name: 'Ribs',
		artists: [{ id: 'a17', name: 'Lorde' }],
		album: { name: 'Pure Heroine', images: [] },
		popularity: 70,
	},
	{
		id: 'trk15',
		name: 'Respect',
		artists: [{ id: 'a20', name: 'Aretha Franklin' }],
		album: { name: 'I Never Loved a Man the Way I Love You', images: [] },
		popularity: 77,
	},
];

// 50 items spread over 7 days (one per ~3.36 hours)
const RECENTLY_PLAYED = Array.from({ length: 50 }, (_, i) => {
	const artistIndex = i % TOP_ARTISTS.length;
	const trackIndex = i % TOP_TRACKS.length;
	const artist = TOP_ARTISTS[artistIndex];
	const track = TOP_TRACKS[trackIndex];
	return {
		track: {
			id: `rp-${i}`,
			name: track.name,
			artists: [{ id: artist.id, name: artist.name }],
			album: track.album,
			popularity: track.popularity,
		},
		// 7 days / 50 items ≈ 12_096_000 ms per item
		played_at: new Date(Date.now() - i * 12_096_000).toISOString(),
	};
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Resolve a screenshot output path relative to the project root (apps/web/). */
function plotPath(filename: string): string {
	return path.join('screenshots', 'plots', filename);
}

/** Wire up Spotify API mocks and inject a fake refresh token. */
async function setupMocks(page: Page): Promise<void> {
	await page.route('**/refresh', async (route) => {
		await route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({ access_token: 'fake_access_token', expires_in: 3600 }),
		});
	});

	await page.route('**/api.spotify.com/**', async (route) => {
		const url = route.request().url();

		if (url.includes('/me/top/artists')) {
			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({
					items: TOP_ARTISTS,
					total: TOP_ARTISTS.length,
					limit: 50,
					offset: 0,
				}),
			});
			return;
		}

		if (url.includes('/me/top/tracks')) {
			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({
					items: TOP_TRACKS,
					total: TOP_TRACKS.length,
					limit: 50,
					offset: 0,
				}),
			});
			return;
		}

		if (url.includes('/me/player/recently-played')) {
			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ items: RECENTLY_PLAYED, next: null }),
			});
			return;
		}

		// Catch-all: return an empty list so any other sync endpoints finish quickly.
		await route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({ items: [], total: 0, next: null, limit: 50, offset: 0 }),
		});
	});

	await page.addInitScript(() => {
		localStorage.setItem('spotify_refresh_token', 'fake_refresh_token_for_testing');
	});
}

/** Wait until at least `minCount` SVG text nodes have visible content. */
async function waitForChartText(page: Page, minCount = 3): Promise<void> {
	await page.waitForFunction(
		(n: number) => {
			const texts = Array.from(document.querySelectorAll('svg text'));
			return texts.filter((t) => (t.textContent ?? '').trim().length > 0).length >= n;
		},
		minCount,
		{ timeout: 20_000 },
	);
}

// ---------------------------------------------------------------------------
// Screenshot tests
// ---------------------------------------------------------------------------

test.describe('Chart plot screenshots (sh-21v)', () => {
	test.beforeEach(async ({ page }) => {
		await setupMocks(page);
		// Visit home first so auth initialises and auto-sync fires before navigating.
		await page.goto('/');
		await page.waitForLoadState('networkidle');
	});

	test('analytics — top artists bar chart', async ({ page }) => {
		await page.goto('/analytics');
		await page.waitForLoadState('networkidle');
		await waitForChartText(page);

		await page.screenshot({ path: plotPath('analytics-top-artists.png'), fullPage: false });
	});

	test('analytics — top tracks bar chart', async ({ page }) => {
		await page.goto('/analytics');
		await page.waitForLoadState('networkidle');

		const topTracksBtn = page.getByRole('button', { name: /top tracks/i });
		if (await topTracksBtn.isVisible()) {
			await topTracksBtn.click();
		}
		await waitForChartText(page);

		await page.screenshot({ path: plotPath('analytics-top-tracks.png'), fullPage: false });
	});

	test('analytics — recent activity line chart', async ({ page }) => {
		await page.goto('/analytics');
		await page.waitForLoadState('networkidle');

		const recentBtn = page.getByRole('button', { name: /recent activity/i });
		if (await recentBtn.isVisible()) {
			await recentBtn.click();
		}
		await waitForChartText(page, 1);

		await page.screenshot({ path: plotPath('analytics-recent-activity.png'), fullPage: false });
	});

	test('analytics/era — era histogram', async ({ page }) => {
		await page.goto('/analytics/era');
		await page.waitForLoadState('networkidle');

		await page.screenshot({ path: plotPath('analytics-era-histogram.png'), fullPage: true });
	});

	test('analytics/genre — genre distribution chart', async ({ page }) => {
		await page.goto('/analytics/genre');
		await page.waitForLoadState('networkidle');

		await page.screenshot({ path: plotPath('analytics-genre-distribution.png'), fullPage: true });
	});

	test('analytics/overlap — playlist overlap view', async ({ page }) => {
		await page.goto('/analytics/overlap');
		await page.waitForLoadState('networkidle');

		await page.screenshot({ path: plotPath('analytics-playlist-overlap.png'), fullPage: true });
	});
});
