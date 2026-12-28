<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	Bonuses and deductions for a roll, each with a name. Attacks also offer the common ones, and what
	range and weather take off.
-->
<script lang="ts">
	import XIcon from '@lucide/svelte/icons/x';
	import { Button } from '#lib/components/ui/index.ts';
	import {
		conditionsFor,
		newModifier,
		presetsFor,
		tapPreset,
		type Conditions,
		type Modifier
	} from '#lib/rules/attack.ts';
	import type { RollRequest } from './dice-context.ts';

	let {
		attack,
		modifiers = $bindable(),
		conditions = $bindable()
	}: {
		attack?: RollRequest['attack'];
		modifiers: Modifier[];
		conditions: Conditions;
	} = $props();

	const box = 'h-10 w-full rounded-md border bg-background px-2 text-sm';
	const signed = (n: number) => (n > 0 ? `+${n}` : `−${-n}`);
	const columns = $derived(
		attack
			? 'grid-cols-[minmax(0,1fr)_3.5rem_3.5rem_3.5rem_2.25rem]'
			: 'grid-cols-[minmax(0,1fr)_4.5rem_2.25rem]'
	);
</script>

<section class="space-y-3 text-sm" aria-label="Bonuses and deductions" data-testid="modifiers">
	{#if attack}
		<div class="grid grid-cols-2 gap-3">
			{#each conditionsFor(attack.type) as c (c.key)}
				<label class="space-y-1">
					<span class="block text-xs text-muted-foreground">{c.label}</span>
					<select class={box} bind:value={conditions[c.key]}>
						{#each c.levels as level, i (level)}<option value={i}>{level}</option>{/each}
					</select>
				</label>
			{/each}
		</div>
		<div class="flex flex-wrap gap-2">
			{#each presetsFor(attack.type) as p (p.name)}
				{@const on = modifiers.some((m) => m.name === p.name)}
				<Button
					type="button"
					size="sm"
					variant="outline"
					class={on ? 'border-primary bg-primary/10 hover:bg-primary/20' : ''}
					aria-pressed={p.adds ? undefined : on}
					onclick={() => (modifiers = tapPreset(modifiers, p))}
				>
					{p.name}
					{signed(p.dice)}{p.damage ? `, ${signed(p.damage)} DV` : ''}
				</Button>
			{/each}
		</div>
		{#if attack.rc}
			<p class="text-xs text-muted-foreground">
				Recoil compensation {attack.rc}. Recoil takes off a die for each bullet above it.
			</p>
		{/if}
	{/if}
	{#if modifiers.length}
		<div class="space-y-2">
			<div class="grid gap-1.5 text-xs text-muted-foreground {columns}" aria-hidden="true">
				<span>Bonus or deduction</span>
				<span>Dice</span>
				{#if attack}<span>Damage</span><span>AP</span>{/if}
			</div>
			{#each modifiers as m (m.id)}
				{@const name = m.name || 'the new one'}
				<div class="grid gap-1.5 {columns}" data-testid="modifier">
					<input
						class={box}
						aria-label="Bonus or deduction"
						maxlength="60"
						placeholder="What for"
						bind:value={m.name}
					/>
					<input
						class={box}
						type="number"
						placeholder="0"
						aria-label="Dice for {name}"
						bind:value={m.dice}
					/>
					{#if attack}
						<input
							class={box}
							type="number"
							placeholder="0"
							aria-label="Damage for {name}"
							bind:value={m.damage}
						/>
						<input
							class={box}
							type="number"
							placeholder="0"
							aria-label="AP for {name}"
							bind:value={m.ap}
						/>
					{/if}
					<button
						type="button"
						class="flex items-center justify-center rounded-md hover:bg-accent"
						aria-label="Remove {name}"
						onclick={() => (modifiers = modifiers.filter((x) => x.id !== m.id))}
					>
						<XIcon class="size-4" aria-hidden="true" />
					</button>
				</div>
			{/each}
		</div>
	{/if}
	<Button
		type="button"
		size="sm"
		variant="outline"
		onclick={() => (modifiers = [...modifiers, newModifier(modifiers)])}
	>
		Add a bonus or deduction
	</Button>
</section>
