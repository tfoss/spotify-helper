import { describe, expect, it } from 'vitest';
import { parsePlaylistRef } from '../src/cli.ts';

describe('parsePlaylistRef', () => {
	it('returns a bare id unchanged', () => {
		expect(parsePlaylistRef('37i9dQZF1DXcBWIGoYBM5M')).toBe('37i9dQZF1DXcBWIGoYBM5M');
	});
	it('extracts id from an open.spotify.com URL', () => {
		expect(parsePlaylistRef('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc')).toBe(
			'37i9dQZF1DXcBWIGoYBM5M',
		);
	});
	it('extracts id from a spotify: URI', () => {
		expect(parsePlaylistRef('spotify:playlist:37i9dQZF1DXcBWIGoYBM5M')).toBe(
			'37i9dQZF1DXcBWIGoYBM5M',
		);
	});
});
