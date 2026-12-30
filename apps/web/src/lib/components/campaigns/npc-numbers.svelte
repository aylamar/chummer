<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	The numbers of an NPC, typed by the GM. Fields left empty show what counts instead: what follows
	from the attributes, or the sheet.
-->
<script lang="ts">
	import { untrack } from 'svelte';
	import { Button, Input, Label } from '#lib/components/ui/index.ts';
	import {
		MAX_WEAPONS,
		NPC_ATTRIBUTES,
		NPC_NUMBER_KEYS,
		NPC_NUMBERS,
		npcNumbers,
		WEAPON_FIELDS,
		type NpcNumber,
		type NpcStats,
		type NpcWeapon
	} from '#lib/rules/npc-stats.ts';

	let { quick, stats = null }: { quick: boolean; stats?: NpcStats | null } = $props();
	type Typed = Record<string, string | number | null | undefined>;
	const attributes = $state<Typed>(untrack(() => ({ ...stats?.attributes })));
	const numbers = $state<Typed>(untrack(() => ({ ...stats?.numbers })));
	const blank = (): NpcWeapon => ({
		name: '',
		dice: null,
		accuracy: '',
		damage: '',
		ap: '',
		notes: ''
	});
	const weapons = $state<NpcWeapon[]>(
		untrack(() => stats?.weapons.map((w) => ({ ...w })) ?? (quick ? [blank()] : []))
	);
	/** What is filled in, as numbers. */
	const filled = (typed: Typed) =>
		Object.fromEntries(
			Object.entries(typed)
				.filter(([, v]) => v !== '' && v !== null && v !== undefined)
				.map(([k, v]) => [k, Number(v)])
		);
	const known = $derived(npcNumbers({ attributes: filled(attributes), numbers: filled(numbers) }));
	const instead = (key: NpcNumber) =>
		quick ? String(known[key] ?? (key === 'dice' ? 1 : '–')) : 'Sheet';
</script>

{#if quick}
	<fieldset>
		<legend class="font-medium">Attributes</legend>
		<p class="mb-1.5 text-xs text-muted-foreground">
			Optional. They fill in the numbers below that you leave empty.
		</p>
		<div class="grid grid-cols-4 gap-3">
			{#each NPC_ATTRIBUTES as a (a)}
				<div class="space-y-1">
					<Label for="npc-{a}">{a}</Label>
					<Input
						id="npc-{a}"
						name="attribute:{a}"
						type="number"
						min="0"
						max="100"
						bind:value={attributes[a]}
					/>
				</div>
			{/each}
		</div>
	</fieldset>
{/if}
<fieldset>
	<legend class="font-medium">Numbers</legend>
	<p class="mb-1.5 text-xs text-muted-foreground">
		{quick
			? 'Only initiative and physical boxes are needed.'
			: 'What you type counts instead of the sheet.'}
		Type them without wounds, which are taken off by themselves. Astral and Matrix initiative are for
		those who project or go into VR, and let you pick that initiative in a fight.
	</p>
	<div class="grid grid-cols-2 gap-3 sm:grid-cols-3">
		{#each NPC_NUMBER_KEYS as key (key)}
			{@const n = NPC_NUMBERS[key]}
			<div class="space-y-1">
				<Label for="npc-{key}">{n.label}</Label>
				<Input
					id="npc-{key}"
					name="number:{key}"
					type="number"
					min={n.min}
					max={n.max}
					placeholder={instead(key)}
					bind:value={numbers[key]}
				/>
			</div>
		{/each}
	</div>
</fieldset>
<fieldset class="space-y-3">
	<legend class="mb-1.5 font-medium">Weapons</legend>
	{#each weapons as w, i (w)}
		<div class="space-y-3 rounded-md border p-3" data-testid="weapon">
			<div class="grid grid-cols-[1fr_5rem] gap-3">
				<div class="space-y-1">
					<Label for="npc-weapon-{i}">Weapon</Label>
					<Input
						id="npc-weapon-{i}"
						name="weapon:{i}:name"
						maxlength={100}
						placeholder="Ares Predator V"
						bind:value={w.name}
					/>
				</div>
				<div class="space-y-1">
					<Label for="npc-weapon-{i}-dice">Dice</Label>
					<Input
						id="npc-weapon-{i}-dice"
						name="weapon:{i}:dice"
						type="number"
						min="0"
						max="200"
						placeholder="10"
						bind:value={w.dice}
					/>
				</div>
			</div>
			<div class="grid grid-cols-3 gap-3">
				{#each WEAPON_FIELDS as f (f.key)}
					<div class={['space-y-1', f.key === 'notes' && 'col-span-3']}>
						<Label for="npc-weapon-{i}-{f.key}">{f.label}</Label>
						<Input
							id="npc-weapon-{i}-{f.key}"
							name="weapon:{i}:{f.key}"
							maxlength={f.max}
							placeholder={f.example}
							bind:value={w[f.key]}
						/>
					</div>
				{/each}
			</div>
			<Button
				size="sm"
				variant="ghost"
				type="button"
				aria-label="Remove weapon {i + 1}"
				onclick={() => weapons.splice(i, 1)}
			>
				Remove weapon
			</Button>
		</div>
	{/each}
	{#if weapons.length < MAX_WEAPONS}
		<Button size="sm" variant="outline" type="button" onclick={() => weapons.push(blank())}>
			Add a weapon
		</Button>
	{/if}
</fieldset>
