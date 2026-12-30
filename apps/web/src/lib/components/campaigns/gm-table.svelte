<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- What the GM needs of each character in play: damage, Edge, initiative, armor and dice pools. -->
<script lang="ts" generics="T extends GmCharacter">
	import Portrait from '#lib/components/portrait.svelte';
	import { nuyen } from '#lib/rules/numbers.ts';
	import { CONVERGENCE, OVERWATCH_MAX } from '@chummer/engine';
	import type { Snippet } from 'svelte';
	import type { Attack } from '#lib/rules/attack.ts';
	import type { GmCharacter } from '#lib/server/gm-screen.ts';
	import ExplainedValue from '../formula/explained-value.svelte';
	import TestPenalties from '../sheet/test-penalties.svelte';
	import TapCounter from './tap-counter.svelte';

	let {
		campaignId,
		characters,
		label,
		testid = 'gm-screen',
		actions,
		onopen,
		onattack
	}: {
		campaignId: string;
		/** At least one. */
		characters: T[];
		/** Heads the column with their names. */
		label: string;
		testid?: string;
		/** Shown under each one's name. */
		actions?: Snippet<[T]>;
		/** Opens one on this page instead of its sheet, if it returns true. */
		onopen?: (c: T) => boolean;
		/** Rolls an attack with one of its weapons. */
		onattack: (c: T, a: Attack) => void;
	} = $props();
	const matrix = $derived(characters.some((c) => c.overwatch !== null));
</script>

{#snippet weapon(c: T, a: Attack)}
	<li data-testid="gm-weapon">
		{#if a.dice}
			<button
				type="button"
				class="-mx-1 rounded px-1 py-0.5 text-left hover:bg-accent"
				onclick={() => onattack(c, a)}
			>
				<span class="sr-only">Attack with</span>
				<span class="font-medium underline decoration-dotted underline-offset-2">{a.name}:</span>
				{a.line}<span class="sr-only">, {c.name}</span>
			</button>
		{:else}
			<span class="font-medium">{a.name}:</span>
			{a.line}
		{/if}
	</li>
{/snippet}

<!-- Laid out for a computer. On a phone the table scrolls sideways. -->
<div class="overflow-x-auto rounded-xl border bg-card">
	<table class="w-full text-sm" data-testid={testid}>
		<thead class="border-b text-left text-xs text-muted-foreground">
			<tr>
				<td colspan={matrix ? 7 : 6}></td>
				<th
					scope="colgroup"
					colspan={characters[0].pools.length}
					class="border-b border-l bg-muted/50 px-2 py-1 text-center font-semibold"
				>
					Dice pools
				</th>
			</tr>
			<tr class="[&>th]:px-2 [&>th]:py-2 [&>th]:align-bottom [&>th]:font-medium">
				<th scope="col">{label}</th>
				<th scope="col" class="text-center">Physical</th>
				<th scope="col" class="text-center">Stun</th>
				<th scope="col" class="text-center">Edge left</th>
				{#if matrix}<th scope="col" class="text-center">Overwatch</th>{/if}
				<th scope="col" class="text-right">Initiative</th>
				<th scope="col" class="text-right">Armor</th>
				{#each characters[0].pools as p, i (p.name)}
					<th scope="col" class={['text-right', i === 0 && 'border-l']}>{p.name}</th>
				{/each}
			</tr>
		</thead>
		<tbody class="divide-y">
			{#each characters as c (c.id)}
				<tr class="[&>*]:px-2 [&>*]:py-3">
					<th scope="row" class="min-w-44 text-left font-normal">
						<div class="flex items-center gap-2">
							{#if c.portrait}
								<Portrait name={c.name} src="/campaigns/{campaignId}/portraits/{c.id}" />
							{/if}
							<div class="min-w-0">
								<a
									class="font-semibold wrap-anywhere hover:underline"
									href="/characters/{c.id}"
									onclick={(e) => {
										// Opening it in a new tab still goes to the sheet.
										if (!e.ctrlKey && !e.metaKey && !e.shiftKey && onopen?.(c)) e.preventDefault();
									}}
								>
									{c.name}
								</a>
								<p class="text-xs text-muted-foreground">
									{[c.metatype, c.player, c.career ? '' : 'in creation']
										.filter(Boolean)
										.join(' · ')}
								</p>
								{#if c.wounds || c.sustaining}
									<p class="text-xs font-medium text-destructive" data-testid="penalties">
										{[
											...(c.wounds ? [`${c.wounds} from wounds`] : []),
											...(c.sustaining ? [`${c.sustaining} from sustaining`] : [])
										].join(', ')}
									</p>
								{/if}
								{#if c.penalties.length}
									<TestPenalties penalties={c.penalties} class="text-xs" />
								{/if}
								{#if c.shortNuyen || c.shortKarma}
									<p class="text-xs font-medium text-destructive" data-testid="short">
										{[
											...(c.shortNuyen ? [`${nuyen(c.shortNuyen)} short for lifestyles`] : []),
											...(c.shortKarma ? [`${c.shortKarma} karma short for training`] : [])
										].join(', ')}
									</p>
								{/if}
								{#if !c.hasRuleset}
									<p class="text-xs text-destructive">
										Its ruleset was deleted, so most numbers are missing.
									</p>
								{/if}
								{#if c.typedWeapons.length}
									<ul class="mt-1 max-w-72 text-xs wrap-anywhere">
										{#each c.typedWeapons as a, i (i)}{@render weapon(c, a)}{/each}
									</ul>
								{/if}
								{#if c.weapons.length}
									<details class="mt-1 max-w-72 text-xs wrap-anywhere">
										<summary class="cursor-pointer py-0.5">
											Weapons ({c.weapons.length})<span class="sr-only"> of {c.name}</span>
										</summary>
										<ul>
											{#each c.weapons as a, i (i)}{@render weapon(c, a)}{/each}
										</ul>
									</details>
								{/if}
								{@render actions?.(c)}
							</div>
						</div>
					</th>
					<td>
						<TapCounter
							character={c}
							track="physical"
							value={c.physical.filled}
							of={c.physical.boxes}
							max={c.physical.boxes + c.physical.overflow}
						/>
					</td>
					<td>
						{#if c.stun.boxes}
							<TapCounter character={c} track="stun" value={c.stun.filled} of={c.stun.boxes} />
						{/if}
					</td>
					<td>
						{#if c.edge.total}
							<TapCounter character={c} track="edge" value={c.edge.spent} of={c.edge.total} />
						{/if}
					</td>
					{#if matrix}
						<td>
							{#if c.overwatch !== null}
								<TapCounter
									character={c}
									track="overwatch"
									value={c.overwatch}
									of={CONVERGENCE}
									max={OVERWATCH_MAX}
								/>
							{/if}
						</td>
					{/if}
					<td class="text-right whitespace-nowrap tabular-nums">
						<ExplainedValue
							title="{c.name}: Initiative"
							value={c.initiative}
							formulas={c.formulas.initiative}
						/>
						{#if c.astral}
							<span class="block text-xs text-muted-foreground">
								<ExplainedValue
									title="{c.name}: Astral initiative"
									value={c.astral}
									formulas={c.formulas.astralInitiative}
								/> astral
							</span>
						{/if}
					</td>
					<td class="text-right font-medium tabular-nums">
						<ExplainedValue title="{c.name}: Armor" value={c.armor} formulas={c.formulas.armor} />
					</td>
					{#each c.pools as p, i (p.name)}
						<td class={['text-right font-medium tabular-nums', i === 0 && 'border-l']}>
							<ExplainedValue
								title="{c.name}: {p.name}"
								value={p.dice ?? '–'}
								formulas={p.dice === null ? [] : p.formulas}
							/>
						</td>
					{/each}
				</tr>
			{/each}
		</tbody>
	</table>
</div>
