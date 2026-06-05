<script lang="ts">
	import { onMount } from 'svelte';
	import { get } from 'svelte/store';
	import { authStore } from '$lib/stores/auth';
	import { hasModifyScopes } from '$lib/spotify/scopes';
	import { RelinkClient } from '$lib/relink/client';
	import {
		approvedUrisFor,
		defaultSelections,
		scanPlaylists,
		totalSelected,
		type ScanProgress,
		type Selections,
	} from '$lib/relink/scan';
	import {
		applyAsNewPlaylist,
		applyInPlace,
		droppedLocalCount,
		type ApplyResult,
		type PlaylistPlan,
		type SpotifyPlaylist,
	} from '@spotify-helper/relink-core';
	import PlaylistPicker from '$components/fix/PlaylistPicker.svelte';
	import FixProgress from '$components/fix/FixProgress.svelte';
	import RelinkReview from '$components/fix/RelinkReview.svelte';

	type Phase = 'loading' | 'connect' | 'pick' | 'scanning' | 'review' | 'applying' | 'done';

	let phase = $state<Phase>('loading');
	let connectReason = $state<'unauthenticated' | 'scopes'>('unauthenticated');
	let error = $state<string | null>(null);

	let client: RelinkClient | null = null;
	let userId = $state('');
	let market = $state('from_token');

	let playlists = $state<SpotifyPlaylist[]>([]);
	let selectedIds = $state<Set<string>>(new Set());
	let includeLocal = $state(true);

	let plans = $state<PlaylistPlan[]>([]);
	let selections = $state<Selections>({});
	let progress = $state<ScanProgress | null>(null);

	let applyMode = $state<'new' | 'in-place'>('new');
	let results = $state<ApplyResult[]>([]);
	let applyWarnings = $state<string[]>([]);

	let selectedCount = $derived(totalSelected(plans, selections));

	function makeClient(): RelinkClient {
		return new RelinkClient(
			() => get(authStore).accessToken,
			() => authStore.refreshAccessToken(),
		);
	}

	async function init() {
		error = null;
		const auth = get(authStore);
		if (!auth.isAuthenticated) {
			connectReason = 'unauthenticated';
			phase = 'connect';
			return;
		}
		if (!hasModifyScopes(auth.grantedScopes)) {
			connectReason = 'scopes';
			phase = 'connect';
			return;
		}
		try {
			client = makeClient();
			const user = await client.getCurrentUser();
			userId = user.id;
			market = user.country ?? 'from_token';
			const all = await client.getAllUserPlaylists();
			// Only playlists you own can be modified.
			playlists = all.filter((p) => p.owner.id === userId);
			selectedIds = new Set();
			phase = 'pick';
		} catch (err) {
			error = err instanceof Error ? err.message : 'Failed to load playlists';
			phase = 'pick';
		}
	}

	onMount(async () => {
		try {
			await authStore.initialize();
		} catch {
			/* handled by init() reading store state */
		}
		await init();
	});

	function toggle(id: string) {
		const next = new Set(selectedIds);
		next.has(id) ? next.delete(id) : next.add(id);
		selectedIds = next;
	}

	function toggleMany(ids: string[], select: boolean) {
		const next = new Set(selectedIds);
		for (const id of ids) {
			select ? next.add(id) : next.delete(id);
		}
		selectedIds = next;
	}

	async function scan() {
		if (!client) return;
		phase = 'scanning';
		error = null;
		progress = null;
		try {
			const ids = playlists.filter((p) => selectedIds.has(p.id)).map((p) => p.id);
			plans = await scanPlaylists(client, ids, userId, market, {
				includeLocal,
				onProgress: (p) => (progress = p),
			});
			selections = defaultSelections(plans);
			phase = 'review';
		} catch (err) {
			error = err instanceof Error ? err.message : 'Scan failed';
			phase = 'pick';
		}
	}

	function onSelect(key: string, uri: string | null) {
		selections = { ...selections, [key]: uri };
	}

	async function apply() {
		if (!client) return;
		phase = 'applying';
		error = null;
		results = [];
		applyWarnings = [];
		try {
			for (const plan of plans) {
				const approvedUris = approvedUrisFor(plan, selections);
				if (approvedUris.size === 0) continue;
				const options = { onlyApproved: true, approvedUris };
				if (applyMode === 'in-place') {
					const dropped = droppedLocalCount(plan, options);
					if (dropped > 0) {
						applyWarnings.push(
							`Skipped "${plan.playlistName}" (in-place): ${dropped} local file(s) would be lost. Use "new playlist" instead.`,
						);
						continue;
					}
					results.push(await applyInPlace(client, plan, options));
				} else {
					results.push(await applyAsNewPlaylist(client, plan, options));
				}
			}
			phase = 'done';
		} catch (err) {
			error = err instanceof Error ? err.message : 'Apply failed';
			phase = 'review';
		}
	}

	function restart() {
		plans = [];
		selections = {};
		results = [];
		applyWarnings = [];
		progress = null;
		init();
	}

	function playlistUrl(id: string): string {
		return `https://open.spotify.com/playlist/${id}`;
	}
</script>

<div class="mx-auto max-w-3xl">
	<h1 class="mb-2 text-2xl font-bold text-gray-900 dark:text-white">Fix Grayed-Out Tracks</h1>
	<p class="mb-6 text-sm text-gray-600 dark:text-gray-400">
		Find unavailable tracks in your playlists and replace them with playable versions.
	</p>

	{#if error}
		<div class="mb-4 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-600 dark:border-red-800 dark:bg-red-950/50 dark:text-red-400">
			{error}
		</div>
	{/if}

	{#if phase === 'loading'}
		<div class="flex items-center gap-3 py-16">
			<div class="h-6 w-6 animate-spin rounded-full border-2 border-green-400 border-t-transparent"></div>
			<span class="text-gray-600 dark:text-gray-400">Loading...</span>
		</div>
	{:else if phase === 'connect'}
		<div class="rounded-xl border border-gray-200 bg-white p-8 text-center dark:border-gray-800 dark:bg-gray-900">
			<p class="mb-4 text-gray-700 dark:text-gray-300">
				{#if connectReason === 'scopes'}
					Fixing tracks needs permission to edit your playlists. Reconnect to grant it — your existing
					data stays intact.
				{:else}
					Connect your Spotify account to scan and fix your playlists.
				{/if}
			</p>
			<button
				onclick={() => authStore.login()}
				class="rounded-lg bg-green-600 px-6 py-3 font-medium text-white hover:bg-green-500"
			>
				{connectReason === 'scopes' ? 'Reconnect Spotify' : 'Connect with Spotify'}
			</button>
		</div>
	{:else if phase === 'pick'}
		{#if playlists.length === 0}
			<p class="py-16 text-center text-gray-500 dark:text-gray-400">No editable playlists found.</p>
		{:else}
			<PlaylistPicker
				{playlists}
				{selectedIds}
				onToggle={toggle}
				onToggleMany={toggleMany}
				onScan={scan}
				{includeLocal}
				onIncludeLocalChange={(v) => (includeLocal = v)}
			/>
		{/if}
	{:else if phase === 'scanning'}
		<FixProgress {progress} />
	{:else if phase === 'review'}
		<RelinkReview {plans} {selections} {onSelect} />

		<div class="sticky bottom-0 mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-gray-200 bg-gray-50 py-4 dark:border-gray-800 dark:bg-gray-950">
			<div class="flex items-center gap-4">
				<label class="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
					<input type="radio" name="applyMode" checked={applyMode === 'new'} onchange={() => (applyMode = 'new')} class="text-green-600" />
					New "(fixed)" playlist
				</label>
				<label class="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
					<input type="radio" name="applyMode" checked={applyMode === 'in-place'} onchange={() => (applyMode = 'in-place')} class="text-green-600" />
					Replace in place
				</label>
			</div>
			<div class="flex items-center gap-3">
				<button
					onclick={restart}
					class="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:border-gray-400 dark:border-gray-600 dark:text-gray-300"
				>
					Back
				</button>
				<button
					onclick={apply}
					disabled={selectedCount === 0}
					class="rounded-lg bg-green-600 px-5 py-2 font-medium text-white hover:bg-green-500 disabled:cursor-not-allowed disabled:opacity-50"
				>
					Apply {selectedCount} replacement{selectedCount === 1 ? '' : 's'}
				</button>
			</div>
		</div>
	{:else if phase === 'applying'}
		<div class="flex items-center gap-3 py-16">
			<div class="h-6 w-6 animate-spin rounded-full border-2 border-green-400 border-t-transparent"></div>
			<span class="text-gray-600 dark:text-gray-400">Applying changes...</span>
		</div>
	{:else if phase === 'done'}
		<div class="space-y-4">
			<div class="rounded-xl border border-green-300 bg-green-50 p-6 dark:border-green-800 dark:bg-green-950/40">
				<p class="font-semibold text-green-700 dark:text-green-400">Done!</p>
				{#if results.length === 0}
					<p class="mt-1 text-sm text-gray-600 dark:text-gray-400">No changes were written.</p>
				{:else}
					<ul class="mt-2 space-y-1 text-sm text-gray-700 dark:text-gray-300">
						{#each results as result (result.playlistId)}
							<li>
								<a href={playlistUrl(result.playlistId)} target="_blank" rel="noopener" class="text-green-700 underline dark:text-green-400">
									{result.playlistName}
								</a>
								— replaced {result.replaced}, {result.trackCount} tracks{#if result.droppedLocals > 0}, dropped {result.droppedLocals} local{/if}
							</li>
						{/each}
					</ul>
				{/if}
			</div>

			{#if applyWarnings.length > 0}
				<div class="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-400">
					<ul class="space-y-1">
						{#each applyWarnings as warning (warning)}
							<li>{warning}</li>
						{/each}
					</ul>
				</div>
			{/if}

			<button
				onclick={restart}
				class="rounded-lg bg-green-600 px-5 py-2 font-medium text-white hover:bg-green-500"
			>
				Fix more playlists
			</button>
		</div>
	{/if}
</div>
