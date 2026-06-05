import { describe, expect, it } from 'vitest';
import { classifyEntries, classifyEntry, grayedEntries } from '../src/detect.ts';
import { makeItem, makeTrack } from './fixtures.ts';

describe('classifyEntry', () => {
	it('marks a playable track as playable', () => {
		const entry = classifyEntry(makeItem(makeTrack({ is_playable: true })), 0);
		expect(entry.status).toBe('playable');
	});

	it('marks is_playable:false as grayed', () => {
		const entry = classifyEntry(makeItem(makeTrack({ is_playable: false })), 3);
		expect(entry.status).toBe('grayed');
		expect(entry.position).toBe(3);
	});

	it('marks a null track as removed', () => {
		const entry = classifyEntry(makeItem(null), 0);
		expect(entry.status).toBe('removed');
		expect(entry.track).toBeNull();
	});

	it('marks a local file as local', () => {
		const entry = classifyEntry(makeItem(makeTrack(), { is_local: true }), 0);
		expect(entry.status).toBe('local');
	});

	it('treats absent is_playable as playable (no market context)', () => {
		const entry = classifyEntry(makeItem(makeTrack({ is_playable: undefined })), 0);
		expect(entry.status).toBe('playable');
	});
});

describe('classifyEntries / grayedEntries', () => {
	it('preserves positions and filters grayed only', () => {
		const items = [
			makeItem(makeTrack({ is_playable: true })),
			makeItem(makeTrack({ is_playable: false })),
			makeItem(null),
			makeItem(makeTrack({ is_playable: false })),
		];
		const entries = classifyEntries(items);
		const grayed = grayedEntries(entries);
		expect(grayed.map((e) => e.position)).toEqual([1, 3]);
	});
});
