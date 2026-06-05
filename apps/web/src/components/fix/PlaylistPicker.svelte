<script lang="ts">
	import type { SpotifyPlaylist } from '@spotify-helper/relink-core';

	interface Props {
		playlists: SpotifyPlaylist[];
		selectedIds: Set<string>;
		onToggle: (id: string) => void;
		/** Add (select=true) or remove (select=false) the given ids from the selection. */
		onToggleMany: (ids: string[], select: boolean) => void;
		onScan: () => void;
		includeLocal: boolean;
		onIncludeLocalChange: (value: boolean) => void;
	}

	let {
		playlists,
		selectedIds,
		onToggle,
		onToggleMany,
		onScan,
		includeLocal,
		onIncludeLocalChange,
	}: Props = $props();

	let query = $state('');

	let filtered = $derived(
		query.trim()
			? playlists.filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase()))
			: playlists,
	);

	// "Select all" reflects and acts on the currently-visible (filtered) set.
	let allVisibleSelected = $derived(
		filtered.length > 0 && filtered.every((p) => selectedIds.has(p.id)),
	);

	function toggleVisible(select: boolean) {
		onToggleMany(
			filtered.map((p) => p.id),
			select,
		);
	}
</script>

<div class="space-y-4">
	<input
		type="text"
		placeholder="Filter playlists by name..."
		bind:value={query}
		class="w-full rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm text-gray-900 placeholder-gray-400 focus:border-green-500 focus:outline-none focus:ring-1 focus:ring-green-500 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
	/>

	<div class="flex flex-wrap items-center justify-between gap-3">
		<label class="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
			<input
				type="checkbox"
				checked={allVisibleSelected}
				onchange={(e) => toggleVisible(e.currentTarget.checked)}
				class="h-4 w-4 rounded border-gray-300 text-green-600 focus:ring-green-500"
			/>
			Select all{#if query.trim()} shown{/if} ({filtered.length})
		</label>

		<label class="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
			<input
				type="checkbox"
				checked={includeLocal}
				onchange={(e) => onIncludeLocalChange(e.currentTarget.checked)}
				class="h-4 w-4 rounded border-gray-300 text-green-600 focus:ring-green-500"
			/>
			Also scan local files
		</label>

		<button
			onclick={onScan}
			disabled={selectedIds.size === 0}
			class="rounded-lg bg-green-600 px-5 py-2 font-medium text-white hover:bg-green-500 disabled:cursor-not-allowed disabled:opacity-50"
		>
			Scan {selectedIds.size} playlist{selectedIds.size === 1 ? '' : 's'}
		</button>
	</div>

	{#if selectedIds.size > 0 && query.trim()}
		<p class="text-xs text-gray-500 dark:text-gray-500">
			{selectedIds.size} selected in total (across all searches)
		</p>
	{/if}

	<ul class="max-h-[28rem] space-y-1 overflow-y-auto rounded-xl border border-gray-200 p-2 dark:border-gray-800">
		{#each filtered as playlist (playlist.id)}
			<li>
				<label
					class="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 hover:bg-gray-100 dark:hover:bg-gray-800"
				>
					<input
						type="checkbox"
						checked={selectedIds.has(playlist.id)}
						onchange={() => onToggle(playlist.id)}
						class="h-4 w-4 rounded border-gray-300 text-green-600 focus:ring-green-500"
					/>
					{#if playlist.images?.[0]?.url}
						<img src={playlist.images[0].url} alt="" class="h-10 w-10 rounded object-cover" />
					{:else}
						<div class="flex h-10 w-10 items-center justify-center rounded bg-gray-200 text-gray-400 dark:bg-gray-700">
							♪
						</div>
					{/if}
					<div class="min-w-0 flex-1">
						<p class="truncate font-medium text-gray-900 dark:text-white">{playlist.name}</p>
						<p class="text-xs text-gray-500 dark:text-gray-500">{playlist.tracks.total} tracks</p>
					</div>
				</label>
			</li>
		{:else}
			<li class="px-3 py-6 text-center text-sm text-gray-500 dark:text-gray-500">
				No playlists match "{query}".
			</li>
		{/each}
	</ul>
</div>
