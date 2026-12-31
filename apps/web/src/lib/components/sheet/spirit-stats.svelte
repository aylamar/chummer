<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- What a spirit or sprite can do at a Force or Level: attributes, dice pools and powers. -->
<script lang="ts">
	import BookRef from '#lib/components/books/book-ref.svelte';
	import { spiritStats, type SpiritType } from '@chummer/engine';
	import PoolValue from './pool-value.svelte';

	let {
		type,
		force,
		name = type.name,
		picked = []
	}: {
		type: SpiritType;
		force: number;
		/** What the dice roller calls it. */
		name?: string;
		/** The optional powers it has. */
		picked?: string[];
	} = $props();
	const stats = $derived(spiritStats(type, force));
	const sprite = $derived(type.kind === 'Sprite');
	const toPick = $derived(stats.optionalCount - picked.length);
	/** Its own limits, so that the roller can tell them from the character's. */
	const limit = (l?: { name: string; value: number }) =>
		l && { name: `${name}: ${l.name}`, value: l.value };
</script>

{#snippet initiative(label: string, i: { value: number; dice: number })}
	<dt class="text-muted-foreground">{label}</dt>
	<dd class="text-right tabular-nums">
		<PoolValue
			roll={{ notOwn: true, dice: i.dice, initiative: i.value, label: `${name}: ${label}` }}
			text="{i.value} + {i.dice}d6"
		/>
	</dd>
{/snippet}

<div class="space-y-3 text-sm" data-testid="spirit-stats">
	<dl class="grid grid-cols-4 gap-1.5 text-center {sprite ? 'sm:grid-cols-5' : 'sm:grid-cols-6'}">
		{#each stats.attributes as a (a.name)}
			<div class="rounded-md bg-muted px-1 py-1 {sprite ? 'max-sm:col-span-2' : ''}">
				<dt class="text-xs text-muted-foreground">{a.name}</dt>
				<dd class="font-semibold tabular-nums">{a.value}</dd>
			</div>
		{/each}
	</dl>

	<dl class="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5">
		{#if stats.initiative}{@render initiative('Initiative', stats.initiative)}{/if}
		{#if stats.astralInitiative}
			{@render initiative('Astral initiative', stats.astralInitiative)}
		{/if}
		{#if stats.defense !== undefined}
			<dt class="text-muted-foreground">Defense</dt>
			<dd class="text-right tabular-nums">
				<PoolValue roll={{ notOwn: true, dice: stats.defense, label: `${name}: Defense` }} />
			</dd>
		{/if}
		{#if stats.resist !== undefined}
			<dt class="text-muted-foreground">Damage resistance</dt>
			<dd class="text-right tabular-nums">
				<PoolValue
					roll={{ notOwn: true, dice: stats.resist, label: `${name}: Damage resistance` }}
				/>
			</dd>
		{/if}
		{#if stats.hardenedArmor}
			<dt class="text-muted-foreground">Immunity to normal weapons</dt>
			<dd class="text-right tabular-nums">{stats.hardenedArmor} hardened armor</dd>
		{/if}
		{#each stats.monitors as m (m.name)}
			<dt class="text-muted-foreground">{m.name} condition monitor</dt>
			<dd class="text-right tabular-nums">{m.boxes}</dd>
		{/each}
	</dl>

	{#if stats.skills.length}
		<div>
			<h4 class="font-medium">Skills</h4>
			<ul class="mt-1 grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
				{#each stats.skills as s (s.name)}
					<li class="flex justify-between gap-2">
						<span class="text-muted-foreground">{s.name}</span>
						<span class="tabular-nums">
							<PoolValue
								roll={{
									notOwn: true,
									dice: s.pool,
									label: `${name}: ${s.name}`,
									limit: limit(s.limit),
									parts: s.parts
								}}
							/>
						</span>
					</li>
				{/each}
			</ul>
		</div>
	{/if}

	{#if stats.limits.length}
		<p>
			<span class="font-medium">Limits:</span>
			{stats.limits.map((l) => `${l.name} ${l.value}`).join(', ')}
		</p>
	{/if}
	{#if type.powers.length}
		<p><span class="font-medium">Powers:</span> {type.powers.join(', ')}</p>
	{/if}
	{#if picked.length}
		<p><span class="font-medium">Optional powers:</span> {picked.join(', ')}</p>
	{/if}
	{#if toPick > 0}
		<p>
			<span class="font-medium">Pick {toPick}{picked.length ? ' more' : ''}:</span>
			{type.optionalPowers.filter((p) => !picked.includes(p)).join(', ')}
		</p>
	{/if}
	{#if type.weaknesses.length}
		<p><span class="font-medium">Weaknesses:</span> {type.weaknesses.join(', ')}</p>
	{/if}
	{#if type.source}
		<p class="text-xs text-muted-foreground">
			<BookRef source={type.source} page={type.page}>{type.source} {type.page}</BookRef>
		</p>
	{/if}
</div>
