<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- What the GM needs of each character in play: damage, Edge, initiative, armor and dice pools. -->
<script lang="ts" generics="T extends GmCharacter">
	import type { Snippet } from 'svelte';
	import type { GmCharacter } from '#lib/server/gm-screen.ts';
	import TapCounter from './tap-counter.svelte';

	let {
		campaignId,
		characters,
		label,
		testid = 'gm-screen',
		actions,
		onopen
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
	} = $props();
</script>

<!-- Laid out for a computer. On a phone the table scrolls sideways. -->
<div class="overflow-x-auto rounded-xl border bg-card">
	<table class="w-full text-sm" data-testid={testid}>
		<thead class="border-b text-left text-xs text-muted-foreground">
			<tr>
				<td colspan="6"></td>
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
								<img
									src="/campaigns/{campaignId}/portraits/{c.id}"
									alt=""
									class="size-10 shrink-0 rounded-md border object-cover"
									loading="lazy"
								/>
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
								{#if c.shortNuyen || c.shortKarma}
									<p class="text-xs font-medium text-destructive" data-testid="short">
										{[
											...(c.shortNuyen
												? [`${c.shortNuyen.toLocaleString('en-US')}¥ short for lifestyles`]
												: []),
											...(c.shortKarma ? [`${c.shortKarma} karma short for training`] : [])
										].join(', ')}
									</p>
								{/if}
								{#if !c.hasRuleset}
									<p class="text-xs text-destructive">
										Its ruleset was deleted, so most numbers are missing.
									</p>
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
					<td class="text-right whitespace-nowrap tabular-nums">
						{c.initiative}
						{#if c.astral}
							<span class="block text-xs text-muted-foreground">{c.astral} astral</span>
						{/if}
					</td>
					<td class="text-right font-medium tabular-nums">{c.armor}</td>
					{#each c.pools as p, i (p.name)}
						<td class={['text-right font-medium tabular-nums', i === 0 && 'border-l']}>
							{p.dice ?? '–'}
						</td>
					{/each}
				</tr>
			{/each}
		</tbody>
	</table>
</div>
