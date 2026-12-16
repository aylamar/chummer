<!--
	Attributes grouped the way players read them: physical, mental and special. Each tile shows the
	value used in tests large, what augmentations add, and the natural maximum.
-->
<script lang="ts">
	import type { Sheet } from '@chummer/engine';
	import { cn } from '#lib/utils.ts';

	let { sheet }: { sheet: Sheet } = $props();

	const NAMES: Record<string, string> = {
		BOD: 'Body',
		AGI: 'Agility',
		REA: 'Reaction',
		STR: 'Strength',
		CHA: 'Charisma',
		INT: 'Intuition',
		LOG: 'Logic',
		WIL: 'Willpower',
		EDG: 'Edge',
		MAG: 'Magic',
		MAGAdept: 'Magic (adept)',
		RES: 'Resonance',
		DEP: 'Depth'
	};
	type Tile = { abbrev: string; total: string; natural?: number; aug?: number; max?: number };
	const all = $derived([...sheet.attributes, ...sheet.specialAttributes]);
	const tile = (abbrev: string): Tile | undefined => {
		const a = all.find((x) => x.abbrev === abbrev);
		if (!a) return undefined;
		return {
			abbrev,
			total: String(a.totalValue),
			natural: a.value,
			aug: a.totalValue - a.value,
			max: a.totalMaximum
		};
	};
	const groups = $derived(
		[
			{ label: 'Physical', tiles: ['BOD', 'AGI', 'REA', 'STR'].map(tile) },
			{ label: 'Mental', tiles: ['CHA', 'INT', 'LOG', 'WIL'].map(tile) },
			{
				label: 'Special',
				tiles: [
					tile('EDG'),
					...sheet.specialAttributes.map((a) => tile(a.abbrev)),
					{ abbrev: 'ESS', total: String(Number(sheet.essence.toFixed(2))) }
				]
			}
		].map((g) => ({ ...g, tiles: g.tiles.filter((t): t is Tile => !!t) }))
	);
</script>

<div class="space-y-3" data-testid="attributes">
	{#each groups as g (g.label)}
		<div>
			<h4 class="mb-1.5 text-xs font-medium text-muted-foreground">{g.label}</h4>
			<dl class="grid grid-cols-4 gap-2">
				{#each g.tiles as t (t.abbrev)}
					<div
						class={cn(
							'rounded-lg border bg-muted/60 px-2 py-2 text-center',
							t.max !== undefined && t.natural === t.max && 'border-primary/50'
						)}
					>
						<dt class="text-[0.7rem] leading-tight text-muted-foreground">
							<abbr title={NAMES[t.abbrev] ?? 'Essence'} class="font-semibold no-underline">
								{t.abbrev}
							</abbr>
							<span class="sr-only sm:not-sr-only"> · {NAMES[t.abbrev] ?? 'Essence'}</span>
						</dt>
						<dd class="text-2xl leading-tight font-bold tabular-nums">{t.total}</dd>
						{#if t.aug}
							<dd class="text-[0.7rem] text-secondary tabular-nums">
								{t.natural}
								{t.aug > 0 ? '+' : '−'}{Math.abs(t.aug)} aug
							</dd>
						{:else if t.max !== undefined}
							<dd class="text-[0.7rem] text-muted-foreground tabular-nums">
								{t.natural === t.max ? 'max' : `of ${t.max}`}
							</dd>
						{/if}
					</div>
				{/each}
			</dl>
		</div>
	{/each}
</div>
