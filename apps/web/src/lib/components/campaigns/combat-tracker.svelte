<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	The initiative tracker on the GM screen: who is in the fight in the order they act, and whose go
	it is. Every button is a form, and the server keeps the fight.
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { FormState } from '#lib/components/form-state.svelte.ts';
	import {
		Alert,
		Button,
		Input,
		Sheet,
		Select,
		confirmFirst,
		type Question
	} from '#lib/components/ui/index.ts';
	import type { Mode } from '#lib/rules/initiative.ts';
	import type { CombatFighter, CombatView } from '#lib/server/campaign-combat.ts';
	import CombatForm from './combat-form.svelte';

	let {
		combat,
		characters,
		npcs
	}: {
		combat: CombatView | null;
		/** The players' characters, and the GM's own. Any of them can be in it. */
		characters: { id: string; name: string; player: string | null }[];
		npcs: { id: string; name: string; metatype: string }[];
	} = $props();
	let picking = $state(false);
	const isFree = (c: { id: string }) => !combat?.fighters.some((f) => f.characterId === c.id);
	const acting = $derived(combat?.fighters.find((f) => f.acting));
	const MODE_NAMES: Record<Mode, string> = {
		physical: 'Physical',
		astral: 'Astral',
		ar: 'Matrix, AR',
		cold: 'Matrix, cold sim',
		hot: 'Matrix, hot sim'
	};
	const status = $derived.by(() => {
		if (!combat) return '';
		if (!combat.fighters.length) return 'Nobody is in the fight.';
		if (combat.pass === 0)
			return combat.unrolled
				? `${combat.unrolled} still to roll initiative`
				: 'Everyone has rolled initiative';
		return acting ? `${acting.name} is acting` : 'Nobody is acting';
	});
	const nextLabel = $derived.by(() => {
		if (!combat) return '';
		const { kind, name } = combat.next;
		if (kind === 'rolls' || (combat.pass === 0 && kind === 'fighter'))
			return `Start turn ${combat.turn}`;
		if (kind === 'pass') return `Next pass: ${name}`;
		if (kind === 'turn') return `New turn: roll again`;
		return name ? `Next: ${name}` : 'Next';
	});
	const nextReason = $derived(
		combat?.next.kind === 'rolls'
			? 'Roll initiative for everyone first'
			: combat?.next.kind === 'none' && 'Nobody can act'
	);
	const sending = new FormState();
	/** Send a field's form once it is changed. */
	const submit = (e: Event) => (e.currentTarget as HTMLSelectElement).form?.requestSubmit();
</script>

{#snippet act(
	action: string,
	label: string,
	fields: Record<string, string>,
	o: {
		name?: string;
		title?: string;
		blocked?: string | false;
		main?: boolean;
		ask?: Question;
	} = {}
)}
	<form method="POST" action="?/{action}" use:enhance={sending.submit}>
		{#each Object.entries(fields) as [name, value] (name)}
			<input type="hidden" {name} {value} />
		{/each}
		<Button
			type="submit"
			size="sm"
			variant={o.main ? 'default' : 'outline'}
			class="max-w-64"
			aria-label={o.name}
			title={o.title}
			{...confirmFirst(o.ask)}
			blocked={o.blocked}
		>
			<span class="truncate">{label}</span>
		</Button>
	</form>
{/snippet}

{#snippet row(f: CombatFighter)}
	<tr
		class={['[&>*]:px-2 [&>*]:py-2', f.acting && 'bg-accent']}
		aria-current={f.acting ? 'step' : undefined}
		data-testid="fighter"
	>
		<td class="w-14 text-right text-xl font-semibold tabular-nums" data-testid="score">
			{f.score ?? '–'}
		</td>
		<th scope="row" class="min-w-44 text-left font-normal">
			<span class={['font-semibold wrap-anywhere', (f.down || f.acted) && 'text-muted-foreground']}>
				{f.name}
			</span>
			<span class="block text-xs text-muted-foreground">
				{[
					f.acting ? 'Acting now' : f.acted ? 'Has acted' : '',
					f.seized ? 'Seized the initiative' : '',
					f.down ? (f.acting ? 'Down' : 'Down, passed over') : '',
					f.shown === false ? 'Hidden from players' : ''
				]
					.filter(Boolean)
					.join(' · ')}
			</span>
			{#if f.halved}
				<span class="block text-xs text-muted-foreground">
					Combat Paralysis halves this first score. Roll does it for you, but type a score already
					halved.
				</span>
			{/if}
		</th>
		<td class="whitespace-nowrap tabular-nums">
			{f.initiative}
			{#if f.modes.length > 1}
				<form method="POST" action="?/mode" class="mt-1" use:enhance={sending.submit}>
					<input type="hidden" name="id" value={f.id} />
					<Select
						name="mode"
						aria-label="Initiative used by {f.name}"
						class="h-9 md:h-8 md:text-xs"
						value={f.mode}
						onchange={submit}
					>
						{#each f.modes as m (m)}<option value={m}>{MODE_NAMES[m]}</option>{/each}
					</Select>
				</form>
			{/if}
		</td>
		<td>
			<div class="flex items-center gap-1.5">
				<form
					method="POST"
					action="?/score"
					class="flex items-center gap-1.5"
					use:enhance={(e) => {
						const after = sending.submit(e);
						return async (r) => {
							if (typeof after === 'function') await after(r);
							if (r.result.type === 'success') e.formElement.reset();
						};
					}}
				>
					<input type="hidden" name="id" value={f.id} />
					<Input
						type="number"
						name="score"
						min="-200"
						max="200"
						required
						class="h-8 w-20"
						placeholder={f.score === null ? 'Rolled' : 'Score'}
						aria-label="{f.score === null ? 'Initiative rolled by' : 'New score for'} {f.name}"
					/>
					<Button type="submit" size="sm" variant="outline" aria-label="Set score of {f.name}">
						Set
					</Button>
				</form>
				{#if f.score === null}
					{@render act('roll', 'Roll', { id: f.id }, { name: `Roll for ${f.name}` })}
				{:else}
					{#each [-5, -10] as by (by)}
						{@render act(
							'adjust',
							`-${-by}`,
							{ id: f.id, by: String(by) },
							{
								name: `-${-by} for ${f.name}`,
								title: by === -5 ? 'Such as for Block, Dodge or Parry' : 'Such as for Full Defense'
							}
						)}
					{/each}
					{#if combat?.turn === 1}
						{@render act(
							'adjust',
							'Surprised',
							{ id: f.id, by: '-10' },
							{
								name: `Surprised: ${f.name}`,
								title: 'Takes 10 off the score. No defense tests until their next Action Phase.'
							}
						)}
					{/if}
				{/if}
			</div>
		</td>
		<td>
			<div class="flex justify-end gap-1.5">
				{#if combat?.pass && !f.acting}
					{@render act(
						'actNow',
						'Act now',
						{ id: f.id },
						{ name: `Act now: ${f.name}`, title: 'Such as after a delayed action' }
					)}
				{/if}
				{@render act(
					'seize',
					f.seized ? 'Undo seize' : 'Seize',
					{ id: f.id, seized: String(!f.seized) },
					{
						name: `${f.seized ? 'Undo seize' : 'Seize the initiative'} for ${f.name}`,
						title: f.seized ? undefined : 'Goes first until the turn ends. Costs a point of Edge.'
					}
				)}
				{#if f.shown !== null}
					{@render act(
						f.characterId ? 'npcShow' : 'showFighter',
						f.shown ? 'Hide' : 'Show',
						{
							[f.characterId ? 'characterId' : 'id']: f.characterId ?? f.id,
							shown: f.shown ? 'no' : 'yes'
						},
						{
							name: `${f.shown ? 'Hide' : 'Show'} ${f.name} ${f.shown ? 'from' : 'to'} players`,
							ask: f.shown
								? undefined
								: {
										title: `Show ${f.name} to the players?`,
										text: `They see the name${f.characterId ? ' and portrait' : ''} at once.`,
										action: 'Show',
										destructive: false
									}
						}
					)}
				{/if}
				{@render act(
					'removeFighter',
					'Leave fight',
					{ id: f.id },
					{ name: `Leave fight: ${f.name}` }
				)}
			</div>
		</td>
	</tr>
{/snippet}

{#if combat}
	<section
		class="overflow-hidden rounded-xl border bg-card"
		aria-labelledby="combat-title"
		data-testid="combat"
	>
		<header class="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b p-3">
			<div>
				<h2 id="combat-title" class="font-semibold">
					Combat turn {combat.turn}{combat.pass ? `, pass ${combat.pass}` : ''}
				</h2>
				<p class="text-sm text-muted-foreground" aria-live="polite" data-testid="combat-status">
					{status}
				</p>
			</div>
			<div class="flex flex-wrap items-center gap-2">
				<Button size="sm" variant="outline" onclick={() => (picking = true)}>Add fighters</Button>
				{@render act(
					'endCombat',
					'End combat',
					{},
					{
						ask: {
							title: 'End this combat?',
							text: 'The turn order is not kept.',
							action: 'End combat'
						}
					}
				)}
				{#if combat.unrolled}
					{@render act('roll', 'Roll for the rest', {}, { main: combat.pass === 0 })}
				{/if}
				{@render act(
					'undo',
					'Back',
					{ at: combat.at },
					{ blocked: !combat.canUndo && 'There is no step to take back' }
				)}
				{@render act('next', nextLabel, { at: combat.at }, { main: true, blocked: nextReason })}
			</div>
		</header>
		{#if sending.problem}<div class="p-3"><Alert>{sending.problem}</Alert></div>{/if}
		{#if combat.fighters.length}
			<!-- Laid out for a computer. On a phone the table scrolls sideways. -->
			<div class="overflow-x-auto">
				<table class="w-full text-sm">
					<thead class="border-b text-left text-xs text-muted-foreground">
						<tr class="[&>*]:px-2 [&>*]:py-2 [&>*]:font-medium">
							<th scope="col" class="text-right">Score</th>
							<th scope="col">Fighter</th>
							<th scope="col">Initiative</th>
							<th scope="col">Change score</th>
							<td></td>
						</tr>
					</thead>
					<tbody class="divide-y">
						{#each combat.fighters as f (f.id)}{@render row(f)}{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</section>
{:else}
	<Button size="sm" variant="outline" onclick={() => (picking = true)}>Start a combat</Button>
{/if}

<Sheet bind:open={picking} title={combat ? 'Add fighters' : 'Start a combat'}>
	<CombatForm
		characters={characters.filter(isFree)}
		npcs={npcs.filter(isFree)}
		starting={!combat}
		ondone={() => (picking = false)}
	/>
</Sheet>
