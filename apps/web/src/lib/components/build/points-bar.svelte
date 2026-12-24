<!-- The sticky bar of build pools: what is used and what is left. -->
<script lang="ts">
	import type { BuildCheck } from '@chummer/engine';
	import { cn } from '#lib/utils.ts';

	let { build }: { build: BuildCheck } = $props();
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
		return key === 'nuyen' ? n.toLocaleString('en-US') : String(Number(n.toFixed(2)));
	};
</script>

<div
	class="sticky top-[3.625rem] z-20 -mx-4 flex gap-2 overflow-x-auto border-b bg-background/95 px-4 py-2 backdrop-blur"
	data-testid="points-bar"
>
	{#each pools as [key, p] (key)}
		<div
			class={cn(
				'shrink-0 rounded-md border px-2 py-1 text-center',
				p.used > p.available && 'border-destructive text-destructive'
			)}
			title="{p.label}: {p.used} of {p.available} used"
			data-testid="pool-{key}"
		>
			<div class="text-[10px] tracking-wide text-muted-foreground uppercase">
				{SHORT[key] ?? key}
			</div>
			<div class="text-sm font-semibold tabular-nums">{left(p.used, p.available, key)}</div>
		</div>
	{/each}
</div>
