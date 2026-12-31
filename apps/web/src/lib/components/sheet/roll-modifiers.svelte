<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	Bonuses and deductions for a roll, each with a name. Attacks also offer the common ones, and what
	range and weather take off.
-->
<script lang="ts">
	import XIcon from '@lucide/svelte/icons/x';
	import { Button, Input, Select } from '#lib/components/ui/index.ts';
	import {
		conditionsFor,
		newModifier,
		presetsFor,
		tapPreset,
		type Conditions,
		type Modifier,
		type Preset
	} from '#lib/rules/attack.ts';
	import type { NamedLimit, RollRequest } from './dice-context.ts';

	let {
		attack,
		presets = [],
		onlimit = undefined,
		modifiers = $bindable(),
		conditions = $bindable()
	}: {
		attack?: RollRequest['attack'];
		/** The common ones for the test, besides those of an attack. */
		presets?: Preset[];
		/** Called with the limit that a tapped preset brings, or without one when it goes. */
		onlimit?: (limit?: NamedLimit) => void;
		modifiers: Modifier[];
		conditions: Conditions;
	} = $props();

	const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
	const offered = $derived([...(attack ? presetsFor(attack.type, attack.modes) : []), ...presets]);
	function tap(p: Preset) {
		modifiers = tapPreset(modifiers, p, offered);
		const names = offered.filter((x) => x.limit).map((x) => x.name);
		if (p.limit || (p.group && names.length))
			onlimit?.(
				offered.findLast((x) => x.limit && modifiers.some((m) => m.name === x.name))?.limit
			);
	}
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
					<Select class="w-full" bind:value={conditions[c.key]}>
						{#each c.levels as level, i (level)}<option value={i}>{level}</option>{/each}
					</Select>
				</label>
			{/each}
		</div>
	{/if}
	{#if offered.length}
		<div class="flex flex-wrap gap-2">
			{#each offered as p (p.name)}
				{@const on = modifiers.some((m) => m.name === p.name)}
				<Button
					type="button"
					size="sm"
					variant="outline"
					class={on ? 'border-primary bg-primary/10 hover:bg-primary/20' : ''}
					aria-pressed={p.adds ? undefined : on}
					onclick={() => tap(p)}
				>
					{p.name}{p.dice || !(p.raisesLimit || p.limit) ? ` ${signed(p.dice)}` : ''}{p.raisesLimit
						? `, limit ${signed(p.raisesLimit)}`
						: ''}{p.damage ? `, ${signed(p.damage)} DV` : ''}{p.cost ? `, -${p.cost}` : ''}
				</Button>
			{/each}
		</div>
	{/if}
	{#if attack}
		{#if attack.rc && !attack.modes}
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
					<Input
						aria-label="Bonus or deduction"
						maxlength={60}
						placeholder="What for"
						bind:value={m.name}
					/>
					<Input type="number" placeholder="0" aria-label="Dice for {name}" bind:value={m.dice} />
					{#if attack}
						<Input
							type="number"
							placeholder="0"
							aria-label="Damage for {name}"
							bind:value={m.damage}
						/>
						<Input type="number" placeholder="0" aria-label="AP for {name}" bind:value={m.ap} />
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
		Add bonus or deduction
	</Button>
</section>
