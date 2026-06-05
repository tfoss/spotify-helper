<script lang="ts">
	import type { ScanProgress } from '$lib/relink/scan';

	interface Props {
		progress: ScanProgress | null;
		label?: string;
	}

	let { progress, label = 'Scanning' }: Props = $props();

	let percent = $derived(
		progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0,
	);
</script>

<div class="rounded-xl border border-gray-200 bg-white p-6 dark:border-gray-800 dark:bg-gray-900">
	<div class="flex items-center gap-3">
		<div
			class="h-5 w-5 animate-spin rounded-full border-2 border-green-400 border-t-transparent"
		></div>
		<span class="font-medium text-gray-900 dark:text-white">
			{label}{#if progress}&nbsp;({progress.index}/{progress.count}){/if}
		</span>
	</div>

	{#if progress}
		<p class="mt-3 truncate text-sm text-gray-600 dark:text-gray-400">{progress.name}</p>
		{#if progress.total > 0}
			<div class="mt-2 h-2 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700">
				<div class="h-full bg-green-500 transition-all" style="width: {percent}%"></div>
			</div>
			<p class="mt-1 text-xs text-gray-500 dark:text-gray-500">
				Checking {progress.done} / {progress.total} unplayable tracks
			</p>
		{:else}
			<p class="mt-2 text-xs text-gray-500 dark:text-gray-500">No unplayable tracks to fix here.</p>
		{/if}
	{/if}
</div>
