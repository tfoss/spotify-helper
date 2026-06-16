<script lang="ts">
	import type { PlaylistPlan, RelinkEntry } from '@spotify-helper/relink-core';
	import {
		candidatesFor,
		omittedTracks,
		relinkKey,
		spotifyTrackUrl,
		type Selections,
	} from '$lib/relink/scan';

	interface Props {
		plans: PlaylistPlan[];
		selections: Selections;
		onSelect: (key: string, uri: string | null) => void;
	}

	let { plans, selections, onSelect }: Props = $props();

	function originalLabel(entry: RelinkEntry): string {
		return `${entry.original.name} — ${entry.original.artists.map((a) => a.name).join(', ')}`;
	}

	const badge: Record<string, { text: string; class: string }> = {
		high: { text: 'auto', class: 'bg-green-100 text-green-700 dark:bg-green-900/50 dark:text-green-400' },
		review: { text: 'review', class: 'bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-400' },
		none: { text: 'no match', class: 'bg-gray-200 text-gray-600 dark:bg-gray-700 dark:text-gray-400' },
	};
</script>

{#snippet spotifyLink(url: string)}
	<a
		href={url}
		target="_blank"
		rel="noopener"
		title="Open in Spotify"
		class="flex shrink-0 items-center gap-1 rounded-full border border-green-300 px-2 py-0.5 text-xs font-medium text-green-700 hover:bg-green-50 dark:border-green-800 dark:text-green-400 dark:hover:bg-green-950/40"
	>
		▶ Spotify
	</a>
{/snippet}

<div class="space-y-8">
	{#each plans as plan (plan.playlistId)}
		{@const omitted = omittedTracks(plan, selections)}
		<section>
			<div class="mb-3 flex flex-wrap items-baseline justify-between gap-2 border-b border-gray-200 pb-2 dark:border-gray-800">
				<h2 class="text-lg font-semibold text-gray-900 dark:text-white">{plan.playlistName}</h2>
				<p class="text-xs text-gray-500 dark:text-gray-500">
					{plan.counts.grayed} grayed · {plan.counts.local} local · {plan.counts.removed} removed
				</p>
			</div>

			{#if omitted.local.length > 0 || omitted.removed > 0}
				<div class="mb-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
					<p class="font-medium">
						{omitted.local.length + omitted.removed} track{omitted.local.length + omitted.removed === 1 ? '' : 's'}
						can't be copied and will be left out:
					</p>
					<ul class="mt-1 list-disc space-y-0.5 pl-5 text-xs">
						{#each omitted.local as entry (entry.position)}
							<li>
								{entry.track?.name ?? 'Unknown'}
								<span class="text-amber-600 dark:text-amber-500">— local file (Spotify can't add these)</span>
							</li>
						{/each}
						{#if omitted.removed > 0}
							<li>{omitted.removed} removed track{omitted.removed === 1 ? '' : 's'} (no longer in Spotify's catalog)</li>
						{/if}
					</ul>
					{#if omitted.local.length > 0}
						<p class="mt-1 text-xs">Pick a replacement below to keep a local track in the copy.</p>
					{/if}
				</div>
			{/if}

			{#if plan.relinks.length === 0}
				<p class="rounded-lg bg-gray-50 px-4 py-3 text-sm text-gray-500 dark:bg-gray-800/50 dark:text-gray-400">
					Nothing unplayable to fix in this playlist. 🎉
				</p>
			{:else}
				<ul class="space-y-3">
					{#each plan.relinks as entry (entry.position)}
						{@const key = relinkKey(plan.playlistId, entry.position)}
						{@const candidates = candidatesFor(entry)}
						{@const selected = selections[key] ?? null}
						<li class="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
							<div class="mb-2 flex items-center gap-2">
								<span class="rounded px-1.5 py-0.5 text-xs font-medium {badge[entry.match.confidence].class}">
									{badge[entry.match.confidence].text}
								</span>
								{#if entry.kind === 'local'}
									<span class="rounded bg-blue-100 px-1.5 py-0.5 text-xs font-medium text-blue-700 dark:bg-blue-900/50 dark:text-blue-400">
										local
									</span>
								{/if}
								<span class="truncate font-medium text-gray-900 dark:text-white">{originalLabel(entry)}</span>
								{#if spotifyTrackUrl(entry.original.uri)}
									{@render spotifyLink(spotifyTrackUrl(entry.original.uri)!)}
								{/if}
							</div>

							{#if candidates.length === 0}
								<p class="pl-1 text-sm text-gray-500 dark:text-gray-500">
									No playable replacement found — will be left as-is.
								</p>
							{:else}
								<div class="space-y-1 pl-1">
									{#each candidates as candidate (candidate.uri)}
										<div class="flex items-center gap-2">
											<label class="flex flex-1 cursor-pointer items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
												<input
													type="radio"
													name={key}
													checked={selected === candidate.uri}
													onchange={() => onSelect(key, candidate.uri)}
													class="text-green-600 focus:ring-green-500"
												/>
												<span class="text-gray-400">→</span>
												{candidate.label}
											</label>
											{#if spotifyTrackUrl(candidate.uri)}
												{@render spotifyLink(spotifyTrackUrl(candidate.uri)!)}
											{/if}
										</div>
									{/each}
									<label class="flex cursor-pointer items-center gap-2 text-sm text-gray-500 dark:text-gray-400">
										<input
											type="radio"
											name={key}
											checked={selected === null}
											onchange={() => onSelect(key, null)}
											class="text-gray-400 focus:ring-gray-400"
										/>
										Skip (leave original)
									</label>
								</div>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
		</section>
	{/each}
</div>
