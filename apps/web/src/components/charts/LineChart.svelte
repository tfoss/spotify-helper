<script lang="ts">
	import { Chart, Svg, Axis, Spline } from 'layerchart';
	import { scalePoint, scaleLinear } from 'd3-scale';
	import type { ChartConfig } from '$lib/charts/types';

	let { config }: { config: ChartConfig } = $props();

	let data = $derived(config.data);
	let labels = $derived(data.map((d) => d.label));
	let maxValue = $derived(Math.max(...data.map((d) => d.value), 0));

	let xScale = $derived(scalePoint().domain(labels));
	let yScale = $derived(scaleLinear().domain([0, maxValue * 1.1]));

	function truncate(label: string, max = 12): string {
		return label.length > max ? label.slice(0, max - 1) + '…' : label;
	}

	// Three-layer fix for axis label visibility (same approach as BarChart):
	// 1. Inline style on tickLabelProps/labelProps — specificity (1,0,0)
	// 2. classes prop with Tailwind arbitrary properties
	// 3. :global CSS with !important below
	const TICK_STYLE = 'stroke: none; stroke-width: 0; fill: #9ca3af;';
	const LABEL_STYLE = 'stroke: none; stroke-width: 0; fill: #d1d5db;';
	const axisClasses = {
		tickLabel: '[stroke:none] [stroke-width:0]',
		label: '[stroke:none] [stroke-width:0]',
	};

	const tickLabelProps = {
		fill: '#9ca3af',
		strokeWidth: 0,
		'font-size': 12,
		style: TICK_STYLE,
	};
	const labelProps = {
		fill: '#d1d5db',
		strokeWidth: 0,
		'font-size': 13,
		style: LABEL_STYLE,
	};
	const ruleProps = { stroke: '#374151' };
	const gridProps = { stroke: '#1f2937' };
</script>

{#if data.length === 0}
	<p class="py-10 text-center text-sm text-gray-500">No data available</p>
{:else}
	<!-- overflow-visible prevents clipping rotated bottom-axis labels -->
	<div class="h-72 w-full overflow-visible">
		<Chart {data} x="label" y="value" {xScale} {yScale} padding={{ left: 72, bottom: 72, top: 8, right: 8 }}>
			<Svg>
				<Axis
					placement="left"
					label={config.yLabel}
					grid={gridProps}
					rule={ruleProps}
					{tickLabelProps}
					{labelProps}
					classes={axisClasses}
				/>
				<Axis
					placement="bottom"
					label={config.xLabel}
					rule={ruleProps}
					format={(v: string) => truncate(v)}
					tickLabelProps={{ ...tickLabelProps, rotate: -35, textAnchor: 'end', style: TICK_STYLE }}
					{labelProps}
					classes={axisClasses}
				/>
				<Spline class="stroke-green-400 stroke-2" fill="transparent" />
			</Svg>
		</Chart>
	</div>
{/if}
