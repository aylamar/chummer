<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Play outside the Matrix: defending, resisting, and the actions of the books with their dice. -->
<script lang="ts">
	import { PLAY_GROUPS, type PlayAction, type Sheet } from '@chummer/engine';
	import { FilterBar } from '#lib/components/ui/index.ts';
	import { attackRequest, sheetAttack } from '#lib/rules/attack.ts';
	import {
		defenseRequest,
		playRequest,
		resistRequest,
		spiritDrain,
		strengthOf,
		suppressiveRequest,
		surpriseRequest
	} from '#lib/rules/play.ts';
	import { partName } from '../attribute-names.ts';
	import BookRef from '../books/book-ref.svelte';
	import Stepper from '../build/stepper.svelte';
	import { matches } from '../search.ts';
	import type { RollRequest } from './dice-context.ts';
	import PoolRow from './pool-row.svelte';
	import PoolValue from './pool-value.svelte';
	import Scatter from './scatter.svelte';
	import Section from './section.svelte';

	let { sheet }: { sheet: Sheet } = $props();
	const d = $derived(sheet.defenses);
	const defenses = $derived<[string, string, RollRequest][]>([
		['Ranged attack', 'Reaction + Intuition', defenseRequest(d, 'ranged')],
		['Melee attack', 'Reaction + Intuition', defenseRequest(d, 'melee')],
		['Suppressive fire', 'Reaction + Edge', suppressiveRequest(d)],
		['Surprise', 'Reaction + Intuition (3)', surpriseRequest(d)]
	]);
	const damage = $derived<RollRequest>({
		dice: sheet.derived.damageResistance,
		label: 'Damage resistance',
		parts: sheet.formulas.damageResistance?.[0]?.parts,
		note: 'Body and armor, against the damage with the net hits of the attack added.',
		incoming: { armor: sheet.derived.armor, knockdown: sheet.derived.limitPhysical }
	});
	/** Magic or Resonance: a spirit or sprite above it does Physical Drain. */
	const power = $derived(
		sheet.specialAttributes.find((a) => a.abbrev === 'MAG' || a.abbrev === 'RES')?.totalValue ?? 1
	);

	let query = $state('');
	let show = $state('');
	const usable = $derived(sheet.actions.filter((a) => !a.missing));
	const missing = $derived(sheet.actions.filter((a) => a.missing));
	const chips = $derived([
		...PLAY_GROUPS.map((g) => ({
			id: g,
			label: g,
			count: usable.filter((a) => a.group === g).length
		})).filter((c) => c.count),
		...(missing.length ? [{ id: 'missing', label: 'Out of reach', count: missing.length }] : [])
	]);
	const section = $derived(chips.some((c) => c.id === show) ? show : (chips[0]?.id ?? ''));
	const searching = $derived(query.trim() !== '');
	// A search looks through everything, so that it also says why an action can't be taken.
	const listed = $derived(
		searching
			? sheet.actions.filter((a) => matches(query, a.name, a.test, a.type, a.group))
			: section === 'missing'
				? missing
				: usable.filter((a) => a.group === section)
	);
	const penalties = $derived({
		wounds: sheet.derived.woundModifier,
		sustaining: sheet.sustainingPenalty
	});
	const willpower = $derived(sheet.attributes.find((a) => a.abbrev === 'WIL')?.totalValue);
	const detail = (a: PlayAction) =>
		[
			a.type,
			a.initiativeCost ? `-${a.initiativeCost} initiative` : '',
			a.edgeCost ? `${a.edgeCost} Edge` : '',
			a.missing ?? a.test
		]
			.filter(Boolean)
			.join(' · ');
	const weaponsFor = (a: PlayAction) =>
		a.weapon ? sheet.weapons.filter((w) => w.equipped && w.type === a.weapon!.type) : [];
	const withWeapon = (a: PlayAction, w: Sheet['weapons'][number]): RollRequest => {
		const roll = attackRequest(sheetAttack(w, penalties, willpower));
		const more = a.weapon!.dice;
		return {
			...roll,
			dice: roll.dice + more,
			label: `${a.name}: ${w.name}`,
			parts: [...(roll.parts ?? []), ...(more ? [{ label: a.name, value: more }] : [])]
		};
	};
	/** The Force or Level picked for an action, and the hits its spirit or sprite rolled. */
	let strengths = $state<Record<string, number>>({});
	let hits = $state<Record<string, number>>({});
	const strength = (a: PlayAction) => strengths[a.id] ?? Math.max(1, Math.trunc(power));
</script>

{#snippet testRow(name: string, note: string, roll: RollRequest)}
	<PoolRow {name} pool={roll.dice} breakdown={roll.parts} detail={note} {roll}>
		{#if roll.note}<p class="mt-1 text-muted-foreground">{roll.note}</p>{/if}
	</PoolRow>
{/snippet}

<div class="grid gap-4 md:grid-cols-2">
	<div class="min-w-0 space-y-4">
		<Section title="Defense">
			<div data-testid="defenses">
				{#each defenses as [name, note, roll] (name)}{@render testRow(name, note, roll)}{/each}
				{@render testRow('Damage', 'Body + armor', damage)}
			</div>
		</Section>
		<Section title="Resistance" count={d.resist.length}>
			<!-- Closed at first, so that on a phone the actions are not far down. -->
			<details>
				<summary class="cursor-pointer py-1 text-sm"> Spells, toxins and special damage </summary>
				<div class="pt-2" data-testid="resist-tests">
					{#each d.resist as t (t.id)}
						{#if t.pool === null}
							<PoolRow name={t.name} aside="Immune" />
						{:else}
							{@render testRow(
								t.name,
								t.parts.map((p) => partName(p.label)).join(' + '),
								resistRequest(t, sheet.derived)
							)}
						{/if}
					{/each}
				</div>
			</details>
		</Section>
		<Section title="Scatter">
			<details>
				<summary class="cursor-pointer py-1 text-sm">Where a missed grenade or spell lands</summary>
				<div class="pt-2"><Scatter /></div>
			</details>
		</Section>
	</div>
	<Section title="Actions" count={sheet.actions.length}>
		<div class="mb-2">
			<FilterBar
				bind:query
				label="Search actions"
				{chips}
				bind:value={
					() => (searching ? '' : section),
					(v) => {
						show = v;
						query = '';
					}
				}
			/>
		</div>
		<div data-testid="play-actions">
			{#each listed as a (a.id)}
				{@const best = a.rolls[0]}
				{@const kind = strengthOf(a)}
				{@const weapons = weaponsFor(a)}
				{@const roll = best && playRequest(a, best, undefined, strength(a), sheet.vehicles)}
				<PoolRow
					name={a.name}
					pool={roll?.dice}
					aside={weapons.length ? 'By weapon' : undefined}
					breakdown={roll?.parts}
					detail={detail(a)}
					{roll}
				>
					{#if kind}
						<div class="mt-2 flex items-center gap-2">
							<span aria-hidden="true">{kind}</span>
							<Stepper
								label="{kind} for {a.name}"
								value={strength(a)}
								min={1}
								max={30}
								onchange={(v: number) => (strengths[a.id] = v)}
							/>
						</div>
					{/if}
					{#each a.rolls as r, i (r.name)}
						{#if i}
							<p class="mt-1 flex justify-between gap-2">
								With {r.name}
								<PoolValue roll={playRequest(a, r, undefined, strength(a), sheet.vehicles)} />
							</p>
						{/if}
						{#each r.specializations as s (s.name)}
							<p class="mt-1 flex justify-between gap-2">
								With {s.name}
								<PoolValue roll={playRequest(a, r, s, strength(a), sheet.vehicles)} />
							</p>
						{/each}
					{/each}
					{#each weapons as w (w.id)}
						<p class="mt-1 flex justify-between gap-2">
							{w.name}
							<PoolValue roll={withWeapon(a, w)} />
						</p>
					{/each}
					{#if a.drain && !a.missing && sheet.magic?.drainPool}
						{@const value = spiritDrain(hits[a.id] ?? 0)}
						{@const what = a.drain === 'spirit' ? 'drain' : 'fading'}
						<div class="mt-2 flex flex-wrap items-center gap-2">
							<span aria-hidden="true">The {a.drain}'s hits</span>
							<Stepper
								label="Hits of the {a.drain} for {a.name}"
								value={hits[a.id] ?? 0}
								max={30}
								onchange={(v: number) => (hits[a.id] = v)}
							/>
							<span>
								Resist {what} of {value}:
								<PoolValue
									roll={{
										dice: sheet.magic.drainPool,
										label: `Resist ${what} from ${a.name}`,
										note:
											strength(a) > power
												? `It is Physical, because the ${kind ?? 'Force'} is above ${power}.`
												: 'It is Stun damage.',
										resist: { what, value }
									}}
									formulas={sheet.formulas.drain}
								/>
							</span>
						</div>
					{/if}
					{#if a.test && a.missing}<p class="mt-2">{a.test}</p>{/if}
					{#if a.text}<p class="mt-1 text-muted-foreground">{a.text}</p>{/if}
					<p class="mt-1 text-xs text-muted-foreground">
						<BookRef source={a.source} page={a.page}>{a.source} p. {a.page}</BookRef>
					</p>
				</PoolRow>
			{:else}
				<p class="text-sm text-muted-foreground">No action matches.</p>
			{/each}
		</div>
	</Section>
</div>
