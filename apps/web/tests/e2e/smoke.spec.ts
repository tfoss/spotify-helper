import { test, expect } from '@playwright/test';

/**
 * Smoke test: verify the app loads without JavaScript errors.
 *
 * This catches wa-sqlite import failures, missing dependencies, and
 * other runtime errors that unit tests (which mock DbClient) can't detect.
 *
 * Does NOT require Spotify auth — just verifies the pages render.
 */

test.describe('App Smoke Test', () => {
	test('home page loads without JS errors', async ({ page }) => {
		const jsErrors: string[] = [];
		page.on('pageerror', (error) => {
			jsErrors.push(error.message);
		});

		await page.goto('/');
		await page.waitForLoadState('networkidle');

		const heading = page.getByRole('heading', { name: 'Spotify Helper' });
		await expect(heading).toBeVisible();

		expect(jsErrors).toEqual([]);
	});

	test('search page loads and shows search UI', async ({ page }) => {
		const jsErrors: string[] = [];
		page.on('pageerror', (error) => {
			jsErrors.push(error.message);
		});

		await page.goto('/search');
		await page.waitForLoadState('networkidle');

		const heading = page.getByRole('heading', { name: /search playlists/i });
		await expect(heading).toBeVisible();

		// The page should show one of these states — but NOT a crash:
		// - Search input (DB ready with data)
		// - "No playlists synced" / "Sync from Spotify" (DB ready but empty)
		// - "Initializing database" / "Database not ready" / "Checking local data" (DB starting)
		// - "Connect Spotify First" (not authenticated)
		// The page should show one of these states — but NOT a crash:
		const pageText = await page.locator('main').textContent().catch(() => '');
		const hasSearchInput = await page.locator('input[type="text"]').isVisible().catch(() => false);
		const textMatches = /initializing|database|not ready|checking local|no playlists synced|sync from spotify|connect spotify/i.test(pageText ?? '');

		expect(hasSearchInput || textMatches).toBe(true);

		expect(jsErrors).toEqual([]);
	});

	test('analytics page loads without JS errors', async ({ page }) => {
		const jsErrors: string[] = [];
		page.on('pageerror', (error) => {
			jsErrors.push(error.message);
		});

		await page.goto('/analytics');
		await page.waitForLoadState('networkidle');

		const heading = page.getByRole('heading', { name: /analytics/i });
		await expect(heading).toBeVisible();

		expect(jsErrors).toEqual([]);
	});

	test('analytics/genre page loads without JS errors', async ({ page }) => {
		const jsErrors: string[] = [];
		page.on('pageerror', (error) => {
			jsErrors.push(error.message);
		});

		await page.goto('/analytics/genre');
		await page.waitForLoadState('networkidle');

		const heading = page.getByRole('heading', { name: /genre distribution/i });
		await expect(heading).toBeVisible();

		expect(jsErrors).toEqual([]);
	});

	test('analytics/era page loads without JS errors', async ({ page }) => {
		const jsErrors: string[] = [];
		page.on('pageerror', (error) => {
			jsErrors.push(error.message);
		});

		await page.goto('/analytics/era');
		await page.waitForLoadState('networkidle');

		const heading = page.getByRole('heading', { name: /era heatmap/i });
		await expect(heading).toBeVisible();

		expect(jsErrors).toEqual([]);
	});

	test('analytics/overlap page loads without JS errors', async ({ page }) => {
		const jsErrors: string[] = [];
		page.on('pageerror', (error) => {
			jsErrors.push(error.message);
		});

		await page.goto('/analytics/overlap');
		await page.waitForLoadState('networkidle');

		const heading = page.getByRole('heading', { name: /playlist overlap/i });
		await expect(heading).toBeVisible();

		expect(jsErrors).toEqual([]);
	});

	test('fix page loads and shows connect prompt when unauthenticated', async ({ page }) => {
		const jsErrors: string[] = [];
		page.on('pageerror', (error) => {
			jsErrors.push(error.message);
		});

		await page.goto('/fix');
		await page.waitForLoadState('networkidle');

		const heading = page.getByRole('heading', { name: /fix grayed-out tracks/i });
		await expect(heading).toBeVisible();

		// Unauthenticated: should prompt to connect, not crash.
		const connect = page.getByRole('button', { name: /connect with spotify/i });
		await expect(connect).toBeVisible();

		expect(jsErrors).toEqual([]);
	});

	test('auth/callback page renders processing state for missing code param', async ({ page }) => {
		const jsErrors: string[] = [];
		page.on('pageerror', (error) => {
			jsErrors.push(error.message);
		});

		// Navigate without code/state params — should render error state, not crash
		await page.goto('/auth/callback');
		await page.waitForLoadState('networkidle');

		// Should show either an error message or the processing spinner — but NOT a crash
		const hasProcessing = await page.getByText(/connecting to spotify/i).isVisible().catch(() => false);
		const hasError = await page.getByRole('heading', { name: /authentication failed/i }).isVisible().catch(() => false);

		expect(hasProcessing || hasError).toBe(true);
		expect(jsErrors).toEqual([]);
	});
});
