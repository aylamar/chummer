<!--
	Attributes grouped the way players read them: physical, mental and special. Each tile shows the
	value used in tests large, what augmentations add, and the natural maximum.
-->
<script lang="ts">
	import { penaltyParts, type Formula, type Sheet } from '@chummer/engine';
	import { cn } from '#lib/utils.ts';
	import ExplainedValue from '../formula/explained-value.svelte';
	import { explained } from '../formula/formula.svelte.ts';
	import { getDiceRoller } from './dice-context.ts';
	import { ATTRIBUTE_NAMES } from '../attribute-names.ts';

	let { sheet }: { sheet: Sheet } = $props();

	type Tile = {
		abbrev: string;
		total: string;
		natural?: number;
		aug?: number;
		max?: number;
		formulas?: Formula[];
	};
	const all = $derived([...sheet.attributes, ...sheet.specialAttributes]);
	const tile = (abbrev: string): Tile | undefined => {
		const a = all.find((x) => x.abbrev === abbrev);
		if (!a) return undefined;
		return {
			abbrev,
			total: String(a.totalValue),
			natural: a.value,
			aug: a.totalValue - a.value,
			max: a.totalMaximum,
			formulas: a.formula && [a.formula]
		};
	};
	const open = getDiceRoller();
	const wounds = $derived(sheet.derived.woundModifier);
	/** What the attribute alone leaves out. */
	const leftOut = (abbrev: string) =>
		[
			...(wounds ? [`the wound modifier of ${wounds}`] : []),
			...penaltyParts(sheet.testPenalties, abbrev).map((p) => `${p.value} for ${p.label}`)
		].join(' and ');
	const roll = (t: Tile) =>
		open?.({
			dice: Number(t.total),
			label: ATTRIBUTE_NAMES[t.abbrev] ?? t.abbrev,
			parts: t.formulas?.[0]?.parts,
			note: leftOut(t.abbrev)
				? `The attribute alone: ${leftOut(t.abbrev)} is not included.`
				: undefined
		});
	const groups = $derived(
		[
			{ label: 'Physical', tiles: ['BOD', 'AGI', 'REA', 'STR'].map(tile) },
			{ label: 'Mental', tiles: ['CHA', 'INT', 'LOG', 'WIL'].map(tile) },
			{
				label: 'Special',
				tiles: [
					tile('EDG'),
					...sheet.specialAttributes.map((a) => tile(a.abbrev)),
					{
						abbrev: 'ESS',
						total: String(Number(sheet.essence.toFixed(2))),
						formulas: sheet.formulas.essence
					}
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
							'relative rounded-lg border bg-muted/60 px-2 py-2 text-center',
							t.max !== undefined && t.natural === t.max && 'border-primary/50'
						)}
					>
						<dt class="text-[0.7rem] leading-tight text-muted-foreground">
							<abbr
								title={ATTRIBUTE_NAMES[t.abbrev] ?? 'Essence'}
								class="font-semibold no-underline"
							>
								{t.abbrev}
							</abbr>
							<span class="sr-only sm:not-sr-only">
								· {ATTRIBUTE_NAMES[t.abbrev] ?? 'Essence'}
							</span>
						</dt>
						<dd class="text-2xl leading-tight font-bold tabular-nums">
							{#if open && t.abbrev !== 'ESS' && Number(t.total) > 0}
								<!-- The button covers the whole tile. -->
								<button
									type="button"
									class="after:absolute after:inset-0 after:rounded-lg hover:after:bg-primary/10"
									aria-label="Roll {ATTRIBUTE_NAMES[t.abbrev] ?? t.abbrev}: {t.total}"
									{...explained(ATTRIBUTE_NAMES[t.abbrev] ?? t.abbrev, t.formulas)}
									onclick={() => roll(t)}
								>
									{t.total}
								</button>
							{:else}
								<ExplainedValue
									title={ATTRIBUTE_NAMES[t.abbrev] ?? 'Essence'}
									value={t.total}
									formulas={t.formulas}
									class="my-0 py-0 after:absolute after:inset-0 after:rounded-lg"
								/>
							{/if}
						</dd>
						{#if t.aug}
							<dd class="text-[0.7rem] text-secondary tabular-nums">
								{t.natural}
								{t.aug > 0 ? '+' : '-'}{Math.abs(t.aug)} aug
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
