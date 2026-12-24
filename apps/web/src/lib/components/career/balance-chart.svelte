<!--
	The balance after each log entry, as Chummer charts it (chtKarma, chtNuyen). Entries are evenly
	spaced rather than placed by date, because a log can mix real dates with in-game ones decades
	apart. The list below the chart gives the same numbers as text.
-->
<script lang="ts">
	import type { ExpenseRow } from '@chummer/engine';

	let {
		rows,
		label,
		format,
		when
	}: {
		rows: ExpenseRow[];
		label: string;
		format: (n: number) => string;
		when: (date: string) => string;
	} = $props();

	const W = 400;
	const H = 88;
	const high = $derived(Math.max(1, ...rows.map((r) => r.balance)));
	const low = $derived(Math.min(0, ...rows.map((r) => r.balance)));
	const x = (i: number) => (i / Math.max(1, rows.length - 1)) * W;
	const y = (n: number) => H - ((n - low) / (high - low)) * H;
	const path = $derived(
		rows.map((r, i) => (i ? `H${x(i)}V${y(r.balance)}` : `M0 ${y(r.balance)}`)).join('')
	);
	let at = $state<number | null>(null);
	const shown = $derived(at === null ? undefined : rows[at]);
	function move(e: PointerEvent & { currentTarget: HTMLElement }) {
		const box = e.currentTarget.getBoundingClientRect();
		const i = Math.round(((e.clientX - box.left) / box.width) * (rows.length - 1));
		at = Math.max(0, Math.min(rows.length - 1, i));
	}
</script>

{#if rows.length > 1}
	<figure class="rounded-lg border bg-card p-3 text-xs text-muted-foreground">
		<figcaption class="mb-2 flex justify-between gap-2 tabular-nums">
			{#if shown}
				<span class="min-w-0 truncate">{when(shown.date)}, {shown.reason}</span>
				<span class="shrink-0 font-medium text-foreground">{format(shown.balance)}</span>
			{:else}
				<span>{label}</span>
				<span>Highest {format(high)}</span>
			{/if}
		</figcaption>
		<div
			class="relative touch-pan-y"
			role="img"
			aria-label="{label} over {rows.length} entries, from {format(rows[0].balance)} to {format(
				rows[rows.length - 1].balance
			)}"
			onpointermove={move}
			onpointerdown={move}
			onpointerleave={() => (at = null)}
		>
			<svg
				viewBox="0 0 {W} {H}"
				preserveAspectRatio="none"
				class="block h-22 w-full overflow-visible"
			>
				<line
					x1="0"
					x2={W}
					y1={y(0)}
					y2={y(0)}
					class="stroke-border"
					vector-effect="non-scaling-stroke"
				/>
				<path
					d={path}
					fill="none"
					class="stroke-primary"
					stroke-width="2"
					stroke-linejoin="round"
					vector-effect="non-scaling-stroke"
				/>
				{#if at !== null}
					<line
						x1={x(at)}
						x2={x(at)}
						y1="0"
						y2={H}
						class="stroke-input"
						vector-effect="non-scaling-stroke"
					/>
				{/if}
			</svg>
			{#if shown && at !== null}
				<span
					class="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary ring-2 ring-card"
					style:left="{(x(at) / W) * 100}%"
					style:top="{(y(shown.balance) / H) * 100}%"
				></span>
			{/if}
		</div>
		<div class="mt-2 flex justify-between">
			<span>{when(rows[0].date)}</span>
			<span>{when(rows[rows.length - 1].date)}</span>
		</div>
	</figure>
{/if}
