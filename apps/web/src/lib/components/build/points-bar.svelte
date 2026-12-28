<!-- The sticky bar of build pools: what is used and what is left. -->
<script lang="ts">
	import { formatNumber } from '#lib/rules/numbers.ts';
	import type { BuildCheck } from '@chummer/engine';
	import { cn } from '#lib/utils.ts';

	let {
		build,
		tabs,
		onopen
	}: { build: BuildCheck; tabs: string[]; onopen: (tab: string) => void } = $props();
	/** Where each pool is spent. Karma goes everywhere, so it opens nothing. */
	const SPENT_ON: Record<string, string[]> = {
		nuyen: ['Gear'],
		attributes: ['Attributes'],
		special: ['Attributes'],
		skills: ['Skills'],
		skillGroups: ['Skills'],
		knowledge: ['Skills'],
		contacts: ['Contacts'],
		spells: ['Magic', 'Resonance'],
		complexForms: ['Resonance', 'Magic'],
		powerPoints: ['Magic', 'Resonance']
	};
	const tabFor = (key: string) => SPENT_ON[key]?.find((t) => tabs.includes(t));
	const SHORT: Record<string, string> = {
		karma: 'Karma',
		nuyen: '¥',
		attributes: 'Attr',
		special: 'Special',
		skills: 'Skills',
		skillGroups: 'Groups',
		knowledge: 'Know',
		contacts: 'Contacts',
		spells: 'Spells',
		complexForms: 'Forms',
		powerPoints: 'PP'
	};
	const pools = $derived(
		Object.entries(build.pools).filter(
			(e): e is [string, NonNullable<(typeof e)[1]>] =>
				!!e[1] && (e[1].available > 0 || e[1].used > 0)
		)
	);
	const left = (used: number, available: number, key: string) => {
		const n = available - used;
		return key === 'nuyen' ? formatNumber(n) : String(Number(n.toFixed(2)));
	};
</script>

<div
	class="sticky top-[3.625rem] z-20 -mx-4 flex gap-2 overflow-x-auto border-b bg-background/95 px-4 py-2 backdrop-blur md:static md:border-0 md:bg-transparent md:py-0 md:backdrop-blur-none"
	data-testid="points-bar"
>
	{#each pools as [key, p] (key)}
		{@const opens = tabFor(key)}
		<svelte:element
			this={opens ? 'button' : 'div'}
			type={opens ? 'button' : undefined}
			role={opens ? 'button' : 'group'}
			onclick={opens ? () => onopen(opens) : undefined}
			class={cn(
				'shrink-0 rounded-md border px-2 py-1 text-center md:min-w-16',
				opens && 'hover:bg-accent',
				p.used > p.available && 'border-destructive text-destructive'
			)}
			title="{p.label}: {p.used} of {p.available} used{opens ? `. Open ${opens}.` : ''}"
			data-testid="pool-{key}"
		>
			<span class="block text-[10px] tracking-wide text-muted-foreground uppercase">
				{SHORT[key] ?? key}
			</span>
			<span class="block text-sm font-semibold tabular-nums" data-testid="left">
				{left(p.used, p.available, key)}
			</span>
		</svelte:element>
	{/each}
</div>
