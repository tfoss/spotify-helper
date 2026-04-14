<script lang="ts">
	import { Chart, Svg, Axis, Bars } from 'layerchart';
	import { scaleBand, scaleLinear } from 'd3-scale';
	import type { ChartConfig } from '$lib/charts/types';

	let { config }: { config: ChartConfig } = $props();

	let data = $derived(config.data);
	let labels = $derived(data.map((d) => d.label));
	let maxValue = $derived(Math.max(...data.map((d) => d.value), 0));

	let xScale = $derived(scaleBand().domain(labels).padding(0.05));
	let yScale = $derived(scaleLinear().domain([0, maxValue * 1.1]));

	// Three-layer fix for axis label visibility (same approach as BarChart):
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
	<div class="h-72 w-full overflow-visible">
		<Chart {data} x="label" y="value" {xScale} {yScale} padding={{ left: 56, bottom: 64, top: 8, right: 8 }}>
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
					ticks={10}
					tickLabelProps={{ ...tickLabelProps, rotate: -35, textAnchor: 'end', style: TICK_STYLE }}
					{labelProps}
					classes={axisClasses}
				/>
				<Bars fill="#3b82f6" radius={0} />
			</Svg>
		</Chart>
	</div>
{/if}
