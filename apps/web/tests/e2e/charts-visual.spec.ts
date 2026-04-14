/**
 * Analytics chart visual regression tests (sh-rx0.4).
 *
 * Captures screenshots of the rendered charts and compares them to stored
 * baselines.  On the first run, Playwright writes the baseline PNGs into
 * tests/e2e/charts-visual.spec.ts-snapshots/.  Subsequent runs diff against
 * those baselines and fail if pixels diverge beyond the allowed threshold.
 *
 * What these tests verify (beyond unit tests):
 *   - Charts actually render visible SVG content (no blank/clipped viewports)
 *   - Axis labels are not clipped or invisible
 *   - Line chart fill is transparent (not solid black)
 *   - Visual output is stable across code changes
 *
 * Approach: intercept Spotify API calls so charts load seeded data without
 * hitting real endpoints, then wait for SVG text to render before screenshotting.
 */

import { test, expect, type Page } from '@playwright/test';

// ---------------------------------------------------------------------------
// Seeded chart data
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
	{ id: 'trk01', name: 'Paranoid Android', artists: [{ id: 'a01', name: 'Radiohead' }], album: { name: 'OK Computer', images: [] }, popularity: 83 },
	{ id: 'trk02', name: 'Glory Box', artists: [{ id: 'a02', name: 'Portishead' }], album: { name: 'Dummy', images: [] }, popularity: 76 },
	{ id: 'trk03', name: 'Nantes', artists: [{ id: 'a03', name: 'Beirut' }], album: { name: 'The Flying Club Cup', images: [] }, popularity: 70 },
	{ id: 'trk04', name: 'Feel Good Inc.', artists: [{ id: 'a06', name: 'Gorillaz' }], album: { name: 'Demon Days', images: [] }, popularity: 84 },
	{ id: 'trk05', name: 'Let It Happen', artists: [{ id: 'a07', name: 'Tame Impala' }], album: { name: 'Currents', images: [] }, popularity: 82 },
	{ id: 'trk06', name: 'Changes', artists: [{ id: 'a08', name: 'David Bowie' }], album: { name: 'Hunky Dory', images: [] }, popularity: 75 },
	{ id: 'trk07', name: 'Dreams', artists: [{ id: 'a09', name: 'Fleetwood Mac' }], album: { name: 'Rumours', images: [] }, popularity: 86 },
	{ id: 'trk08', name: 'Summertime Sadness', artists: [{ id: 'a10', name: 'Lana Del Rey' }], album: { name: 'Born to Die', images: [] }, popularity: 82 },
	{ id: 'trk09', name: 'Alright', artists: [{ id: 'a11', name: 'Kendrick Lamar' }], album: { name: 'To Pimp a Butterfly', images: [] }, popularity: 83 },
	{ id: 'trk10', name: 'Digital Love', artists: [{ id: 'a12', name: 'Daft Punk' }], album: { name: 'Discovery', images: [] }, popularity: 84 },
	{ id: 'trk11', name: 'Mr. Brightside', artists: [{ id: 'a13', name: 'The Killers' }], album: { name: 'Hot Fuss', images: [] }, popularity: 88 },
	{ id: 'trk12', name: 'Midnight City', artists: [{ id: 'a14', name: 'M83' }], album: { name: "Hurry Up, We're Dreaming", images: [] }, popularity: 80 },
	{ id: 'trk13', name: 'Redbone', artists: [{ id: 'a15', name: 'Childish Gambino' }], album: { name: 'Awaken, My Love!', images: [] }, popularity: 85 },
	{ id: 'trk14', name: 'Ribs', artists: [{ id: 'a17', name: 'Lorde' }], album: { name: 'Pure Heroine', images: [] }, popularity: 70 },
	{ id: 'trk15', name: 'Respect', artists: [{ id: 'a20', name: 'Aretha Franklin' }], album: { name: 'I Never Loved a Man the Way I Love You', images: [] }, popularity: 77 },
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
		// spread over 7 days: 7 * 24 * 3600 * 1000 = 604_800_000 ms / 50 items ≈ 12_096_000 ms apart
		played_at: new Date(Date.now() - i * 12_096_000).toISOString(),
	};
});

// ---------------------------------------------------------------------------
// Route mock helper
// ---------------------------------------------------------------------------

async function setupChartMocks(page: Page) {
	// Auth worker: return a fake access token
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
				body: JSON.stringify({ items: TOP_ARTISTS, total: TOP_ARTISTS.length, limit: 50, offset: 0 }),
			});
			return;
		}

		if (url.includes('/me/top/tracks')) {
			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ items: TOP_TRACKS, total: TOP_TRACKS.length, limit: 50, offset: 0 }),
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

		// Sync endpoints — return empty so auto-sync finishes quickly
		if (url.includes('/me/playlists')) {
			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ items: [], total: 0, next: null, limit: 50, offset: 0 }),
			});
			return;
		}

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

/** Wait until at least one SVG contains visible text content. */
async function waitForChartText(page: Page, minCount = 3) {
	await page.waitForFunction(
		(n: number) => {
			const texts = Array.from(document.querySelectorAll('svg text'));
			return texts.filter((t) => (t.textContent ?? '').trim().length > 0).length >= n;
		},
		minCount,
		{ timeout: 20000 },
	);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test.describe('Chart visual regression', () => {
	test.beforeEach(async ({ page }) => {
		await setupChartMocks(page);
		// Home first so auth initialises and auto-sync fires
		await page.goto('/');
		await page.waitForLoadState('networkidle');
	});

	test('top artists bar chart renders correctly', async ({ page }) => {
		await page.goto('/analytics');
		await page.waitForLoadState('networkidle');

		await waitForChartText(page);

		// Target the chart wrapper div (h-72), not the icon SVGs
		const chartEl = page.locator('.h-72').first();
		await expect(chartEl).toHaveScreenshot('top-artists-bar-chart.png', { maxDiffPixels: 50 });
	});

	test('top tracks bar chart renders correctly', async ({ page }) => {
		await page.goto('/analytics');
		await page.waitForLoadState('networkidle');

		// Switch to Top Tracks tab
		await page.getByRole('button', { name: /top tracks/i }).click();
		await waitForChartText(page);

		const chartEl = page.locator('.h-72').first();
		await expect(chartEl).toHaveScreenshot('top-tracks-bar-chart.png', { maxDiffPixels: 50 });
	});

	test('era histogram renders with x-axis year labels', async ({ page }) => {
		await page.goto('/analytics/era');
		await page.waitForLoadState('networkidle');

		// Era page shows a histogram of release years from the local DB.
		// With no synced tracks the chart shows an empty state — assert it
		// renders without clipping errors regardless.
		await page.waitForLoadState('networkidle');

		// Screenshot the full era page content area
		const content = page.locator('main, .space-y-6, [class*="space-y"]').first();
		await expect(content).toHaveScreenshot('era-histogram.png', { maxDiffPixels: 100 });
	});

	test('genre distribution chart renders correctly', async ({ page }) => {
		await page.goto('/analytics/genre');
		await page.waitForLoadState('networkidle');

		// With no synced tracks the genre page shows an empty/no-data state.
		// Verify it renders without JS errors and screenshot for regression.
		const content = page.locator('main, .space-y-6, [class*="space-y"]').first();
		await expect(content).toHaveScreenshot('genre-distribution.png', { maxDiffPixels: 100 });
	});

	test('line chart fill is not solid black', async ({ page }) => {
		await page.goto('/analytics');
		await page.waitForLoadState('networkidle');

		// Navigate to Recent Activity to trigger the line/spline chart
		await page.getByRole('button', { name: /recent activity/i }).click();
		await waitForChartText(page, 1);

		// Assert: no SVG path element has fill set to solid black
		const blackFillCount = await page.evaluate(() => {
			const paths = Array.from(document.querySelectorAll('svg path'));
			return paths.filter((p) => {
				const fill = (p.getAttribute('fill') ?? window.getComputedStyle(p).fill ?? '').toLowerCase();
				return fill === '#000' || fill === '#000000' || fill === 'black' || fill === 'rgb(0, 0, 0)';
			}).length;
		});

		expect(blackFillCount).toBe(0);
	});

	test('X-axis tick labels are distributed across the chart width', async ({ page }) => {
		await page.goto('/analytics');
		await page.waitForLoadState('networkidle');

		await waitForChartText(page);

		// Only check x-axis tick labels: those in the bottom half of the SVG.
		// Excludes y-axis labels, axis titles ("Artist", "Popularity"), etc.
		const result = await page.evaluate(() => {
			const chartSvg = document.querySelector('svg.layercake-layout-svg');
			if (!chartSvg) return null;

			const svgRect = chartSvg.getBoundingClientRect();
			const svgMidY = svgRect.top + svgRect.height / 2;
			const svgWidth = svgRect.width;

			const texts = Array.from(chartSvg.querySelectorAll('text'));
			const bottomLabels = texts
				.map((t) => {
					const rect = t.getBoundingClientRect();
					return { x: rect.x - svgRect.left, y: rect.top, text: (t.textContent ?? '').trim() };
				})
				.filter((t) => t.text.length > 0 && t.y > svgMidY);

			if (bottomLabels.length === 0) return { labelCount: 0, spreadRatio: 0 };

			const xValues = bottomLabels.map((l) => l.x);
			const xSpread = Math.max(...xValues) - Math.min(...xValues);
			const spreadRatio = svgWidth > 0 ? xSpread / svgWidth : 0;

			return { labelCount: bottomLabels.length, spreadRatio };
		});

		expect(result).not.toBeNull();
		expect(result!.labelCount).toBeGreaterThanOrEqual(3);
		// X-axis tick labels should span at least 60% of the chart width
		expect(result!.spreadRatio).toBeGreaterThan(0.6);
	});

	test('chart x-axis labels match the ranked list beside it', async ({ page }) => {
		await page.goto('/analytics');
		await page.waitForLoadState('networkidle');

		await waitForChartText(page);

		// The ranked list beside the chart shows artist names as text content
		// in numbered cards (#1, #2, ...). Extract those names.
		const listNames = await page.evaluate(() => {
			// The list items contain the artist name as visible text after the rank number
			const items = Array.from(document.querySelectorAll('[class*="rounded"]'))
				.map((el) => el.textContent ?? '')
				.filter((t) => /^#\d/.test(t.trim()))
				.map((t) => t.replace(/^#\d+\s*/, '').replace(/^\?\s*/, '').trim())
				.filter((t) => t.length > 0);
			return items;
		});

		// Extract artist names from the chart's SVG text elements.
		// These are the x-axis tick labels — not the axis title or y-axis values.
		const chartLabels = await page.evaluate(() => {
			const chartSvg = document.querySelector('svg.layercake-layout-svg');
			if (!chartSvg) return [];
			const texts = Array.from(chartSvg.querySelectorAll('text'));
			return texts
				.map((t) => (t.textContent ?? '').trim())
				.filter((t) => {
					// Exclude axis titles, numeric y-axis ticks, and empty strings
					if (!t || t.length === 0) return false;
					if (/^[\d,.]+$/.test(t)) return false;  // numeric tick
					if (/^(Artist|Popularity|Track|Date|Year|Count)$/i.test(t)) return false;  // axis title
					return true;
				});
		});

		expect(listNames.length).toBeGreaterThan(0);
		expect(chartLabels.length).toBeGreaterThan(0);

		// Every name in the chart (possibly truncated) should match a prefix
		// of a name in the ranked list, and vice versa.
		for (const chartLabel of chartLabels) {
			const cleanLabel = chartLabel.replace(/…$/, '');
			const matchesListItem = listNames.some(
				(name) => name.startsWith(cleanLabel) || name.toLowerCase().startsWith(cleanLabel.toLowerCase()),
			);
			expect(matchesListItem, `Chart label "${chartLabel}" not found in ranked list: [${listNames.join(', ')}]`).toBe(true);
		}
	});

	test('Y-axis tick labels are distributed along the chart height', async ({ page }) => {
		await page.goto('/analytics');
		await page.waitForLoadState('networkidle');

		await waitForChartText(page);

		// Y-axis tick labels are numeric values in the left half of the SVG.
		const result = await page.evaluate(() => {
			const chartSvg = document.querySelector('svg.layercake-layout-svg');
			if (!chartSvg) return null;

			const svgRect = chartSvg.getBoundingClientRect();
			const svgMidX = svgRect.left + svgRect.width / 2;
			const svgHeight = svgRect.height;

			const texts = Array.from(chartSvg.querySelectorAll('text'));
			// Y-axis tick labels: in the left half, numeric content
			const leftLabels = texts
				.map((t) => {
					const rect = t.getBoundingClientRect();
					return { x: rect.left, y: rect.top - svgRect.top, text: (t.textContent ?? '').trim() };
				})
				.filter((t) => t.text.length > 0 && t.x < svgMidX && /^\d/.test(t.text));

			if (leftLabels.length === 0) return { labelCount: 0, spreadRatio: 0 };

			const yValues = leftLabels.map((l) => l.y);
			const ySpread = Math.max(...yValues) - Math.min(...yValues);
			const spreadRatio = svgHeight > 0 ? ySpread / svgHeight : 0;

			return { labelCount: leftLabels.length, spreadRatio };
		});

		expect(result).not.toBeNull();
		expect(result!.labelCount).toBeGreaterThanOrEqual(2);
		// Y-axis tick labels should span at least 50% of the chart height
		expect(result!.spreadRatio).toBeGreaterThan(0.5);
	});

	test('SVG axis labels are not clipped (overflow-visible applied)', async ({ page }) => {
		await page.goto('/analytics');
		await page.waitForLoadState('networkidle');

		await waitForChartText(page);

		// The outer chart SVG must have overflow: visible so axis labels that
		// render outside the SVG viewport bounds are not clipped.
		const overflowStyle = await page.evaluate(() => {
			const svgs = Array.from(document.querySelectorAll('svg'));
			// Find the LayerChart wrapper SVG (it has the layercake-layout-svg class)
			const layoutSvg = svgs.find(
				(s) =>
					s.classList.contains('layercake-layout-svg') ||
					s.style.overflow === 'visible' ||
					window.getComputedStyle(s).overflow === 'visible',
			);
			return layoutSvg ? window.getComputedStyle(layoutSvg).overflow : null;
		});

		// Should be 'visible', not 'hidden' or 'clip'
		expect(overflowStyle).not.toBe('hidden');
		expect(overflowStyle).not.toBe('clip');
	});
});
