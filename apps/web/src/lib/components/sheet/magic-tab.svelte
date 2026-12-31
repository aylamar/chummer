<script lang="ts">
	import type { Sheet } from '@chummer/engine';
	import { Button } from '#lib/components/ui/index.ts';
	import DisclosureRow from '#lib/components/ui/disclosure-row.svelte';
	import { castRequest, reachOf, spellDamage } from '#lib/rules/cast.ts';
	import { categoryNames } from '#lib/rules/spirits.ts';
	import Stepper from '../build/stepper.svelte';
	import ExplainedValue from '../formula/explained-value.svelte';
	import CastControls from './cast-controls.svelte';
	import ItemName from './item-name.svelte';
	import PoolValue from './pool-value.svelte';
	import PoolRow from './pool-row.svelte';
	import Section from './section.svelte';
	import { getSheetActions } from './sheet-actions.svelte.ts';
	import SpiritStats from './spirit-stats.svelte';

	let { sheet }: { sheet: Sheet } = $props();
	const getActions = getSheetActions();
	const actions = $derived(getActions?.());
	const sustaining = $derived(new Set(sheet.sustained.map((s) => s.objectId)));
	const m = $derived(sheet.magic!);
	const isTechno = $derived(m.kind === 'Technomancer');
	const drainLabel = $derived(isTechno ? 'Fading' : 'Drain');
	/** Magic or Resonance: the highest Force or Level without Physical drain. */
	const magic = $derived(
		sheet.specialAttributes.find((a) => a.abbrev === (isTechno ? 'RES' : 'MAG'))?.totalValue ?? 1
	);
	let chosen = $state<Record<string, number>>({});
	/** The Force picked for a spell: until then the one it is sustained at, or Magic. */
	const forceOf = (id: string) =>
		chosen[id] ??
		sheet.sustained.find((s) => s.objectId === id)?.force ??
		Math.max(1, Math.trunc(magic));
	/** Drams of reagents to spend on a spell: they set its limit in place of the Force. */
	let drams = $state<Record<string, number>>({});
	const strength = $derived(isTechno ? 'Level' : 'Force');
	const services = (n: number) => (isTechno ? 'task' : 'service') + (n === 1 ? '' : 's');
	let pickedForce = $state<number>();
	/** The Force to show the spirits the character can summon at: Magic until one is picked. */
	const callForce = $derived(pickedForce ?? Math.min(20, Math.max(1, Math.trunc(magic))));
	const attrs = (s?: string) => s?.replace(/[{}]/g, '') ?? '';
</script>

<div class="grid gap-4 md:grid-cols-2">
	<Section title={isTechno ? 'Resonance' : 'Magic'}>
		<dl class="grid grid-cols-2 gap-x-4 gap-y-1 text-sm" data-testid="magic-summary">
			<dt class="text-muted-foreground">Type</dt>
			<dd class="text-right">{m.kind}</dd>
			{#if m.tradition}
				<dt class="text-muted-foreground">{isTechno ? 'Stream' : 'Tradition'}</dt>
				<dd class="text-right"><ItemName id="tradition">{m.tradition}</ItemName></dd>
			{/if}
			{#if m.drainAttributes}
				<dt class="text-muted-foreground">{drainLabel} resistance</dt>
				<dd class="text-right tabular-nums">
					{attrs(m.drainAttributes)} =
					<PoolValue
						roll={{ dice: m.drainPool ?? 0, label: `${drainLabel} resistance` }}
						formulas={sheet.formulas.drain}
					/>
				</dd>
			{/if}
			<dt class="text-muted-foreground">{isTechno ? 'Submersion' : 'Initiate'} grade</dt>
			<dd class="text-right tabular-nums">{m.initiateGrade}</dd>
			{#if m.mentor}
				<dt class="text-muted-foreground">{isTechno ? 'Paragon' : 'Mentor spirit'}</dt>
				<dd class="text-right"><ItemName id="mentor">{m.mentor}</ItemName></dd>
			{/if}
			{#if m.powerPoints}
				<dt class="text-muted-foreground">Power points</dt>
				<dd class="text-right tabular-nums">
					{Number(m.powerPoints.used.toFixed(2))} of <ExplainedValue
						title="Power points"
						value={m.powerPoints.available}
						formulas={sheet.formulas.powerPoints}
					/>
				</dd>
			{/if}
		</dl>
		{#if m.activeFoci > magic}
			<p class="mt-2 text-sm text-destructive" data-testid="focus-addiction">
				Your active foci have Force {m.activeFoci} together, more than your Magic of {magic}. You
				risk focus addiction.
			</p>
		{/if}
	</Section>

	{#if sheet.sustained.length}
		<Section title="Sustaining" count={sheet.sustained.length}>
			{#if sheet.sustainingPenalty}
				<p class="text-sm text-destructive">{sheet.sustainingPenalty} dice on other tests</p>
			{/if}
			<ul class="text-sm" data-testid="sheet-sustained">
				{#each sheet.sustained as x (x.id)}
					<li class="flex items-center justify-between gap-2 border-b py-2 last:border-b-0">
						<span class="min-w-0">
							{x.name}
							<span class="text-muted-foreground">
								{x.kind === 'ComplexForm' ? 'Level' : 'Force'}
								{x.force}
							</span>
							{#if x.changesSheet && actions}
								<span class="mt-1 flex items-center gap-2">
									<span aria-hidden="true">Net hits on you</span>
									<Stepper
										label="Net hits of {x.name} on you"
										value={x.netHits}
										max={30}
										onchange={(netHits: number) =>
											void actions.send({ type: 'updateSustained', id: x.id, netHits })}
									/>
								</span>
							{:else if x.changesSheet && x.netHits}
								<span class="text-muted-foreground">, {x.netHits} net hits on you</span>
							{/if}
						</span>
						{#if actions}
							<Button
								size="sm"
								variant="outline"
								type="button"
								aria-label="Stop sustaining {x.name}"
								disabled={actions.busy}
								onclick={() => void actions.send({ type: 'dropSustained', id: x.id })}
							>
								Stop
							</Button>
						{/if}
					</li>
				{/each}
			</ul>
		</Section>
	{/if}

	{#if m.spells.length}
		<Section title="Spells" count={m.spells.length}>
			{#each m.spells as s (s.id)}
				<PoolRow
					name={s.name}
					pool={s.pool}
					breakdown={s.breakdown}
					detail="{s.category} · {s.type} · {s.range} · {s.duration} · DV {s.dv}{sustaining.has(
						s.id
					)
						? ' · Sustaining'
						: ''}"
					roll={castRequest(s, forceOf(s.id), drams[s.id])}
				>
					{@const damage = spellDamage(s, forceOf(s.id))}
					{@const reach = reachOf(s, forceOf(s.id), Math.trunc(magic))}
					{#if s.descriptors}<p class="text-muted-foreground">{s.descriptors}</p>{/if}
					{#if damage}<p>Damage: {damage}</p>{/if}
					{#if reach}<p>{reach}.</p>{/if}
					<CastControls
						{actions}
						kind="Spell"
						id={s.id}
						name={s.name}
						dv={s.dv}
						bind:force={() => forceOf(s.id), (v) => (chosen[s.id] = v)}
						bind:drams={() => drams[s.id] ?? 0, (v) => (drams[s.id] = v)}
						{magic}
						drainPool={m.drainPool ?? 0}
						sustainable={s.duration === 'S'}
					/>
					<p class="mt-1"><ItemName id={s.id}>What {s.name} does</ItemName></p>
				</PoolRow>
			{/each}
		</Section>
	{/if}

	{#if m.powers.length}
		<Section title="Adept powers" count={m.powers.length}>
			<ul class="text-sm">
				{#each m.powers as p (p.id)}
					<li class="flex justify-between gap-2 border-b py-2 last:border-b-0">
						<span>
							<ItemName id={p.id}>
								{p.name}{p.extra ? ` (${p.extra})` : ''}{p.rating > 1 ? ` ${p.rating}` : ''}
							</ItemName>
						</span>
						<span class="text-muted-foreground tabular-nums">
							{p.granted ? 'Free' : `${p.points} PP`}{p.free && !p.granted
								? ` · ${p.free} free`
								: ''}
						</span>
					</li>
				{/each}
			</ul>
		</Section>
	{/if}

	{#if m.complexForms.length}
		<Section title="Complex forms" count={m.complexForms.length}>
			{#each m.complexForms as c (c.id)}
				<PoolRow
					name={c.name}
					pool={c.pool}
					breakdown={c.breakdown}
					detail="Target {c.target} · {c.duration} · FV {c.fv}{sustaining.has(c.id)
						? ' · Sustaining'
						: ''}"
					roll={{ limit: { name: 'Level', value: forceOf(c.id) } }}
				>
					<CastControls
						{actions}
						kind="ComplexForm"
						id={c.id}
						name={c.name}
						dv={c.fv}
						bind:force={() => forceOf(c.id), (v) => (chosen[c.id] = v)}
						{magic}
						drainPool={m.drainPool ?? 0}
						sustainable={c.duration === 'S'}
					/>
					<p class="mt-1"><ItemName id={c.id}>What {c.name} does</ItemName></p>
				</PoolRow>
			{/each}
		</Section>
	{/if}

	{#if m.spirits.length}
		<Section title={isTechno ? 'Sprites' : 'Spirits'} count={m.spirits.length}>
			<ul class="divide-y text-sm" data-testid="sheet-spirits">
				{#each m.spirits as s (s.id)}
					{@const type = m.spiritTypes.find((t) => t.name === s.type)}
					<DisclosureRow
						title={s.name}
						subtitle={[
							s.name !== s.type && s.type,
							`${strength} ${s.force}`,
							`${s.services} ${services(s.services)}`,
							!s.bound && 'unbound',
							s.fettered && 'fettered'
						]
							.filter(Boolean)
							.join(' · ')}
					>
						{#if type}
							<SpiritStats {type} force={s.force} name={s.name} picked={s.optionalPowers} />
						{:else}
							<p class="text-muted-foreground">The ruleset has no stats for a {s.type}.</p>
						{/if}
					</DisclosureRow>
				{/each}
			</ul>
		</Section>
	{/if}

	{#if m.callable.length}
		<Section title={isTechno ? 'Sprites you can compile' : 'Spirits you can summon'}>
			<div class="flex items-center gap-2 pb-2 text-sm">
				<span aria-hidden="true">{strength}</span>
				<Stepper
					label="{strength} to {isTechno ? 'compile' : 'summon'} at"
					value={callForce}
					min={1}
					max={20}
					onchange={(v: number) => (pickedForce = v)}
				/>
			</div>
			<ul class="divide-y text-sm" data-testid="callable-spirits">
				{#each m.callable as s (s.name)}
					{@const type = m.spiritTypes.find((t) => t.name === s.name)}
					<DisclosureRow title={s.name} subtitle={categoryNames(s.categories)}>
						{#if type}
							<SpiritStats {type} force={callForce} />
						{:else}
							<p class="text-muted-foreground">The ruleset has no stats for a {s.name}.</p>
						{/if}
					</DisclosureRow>
				{/each}
			</ul>
		</Section>
	{/if}

	{#if m.metamagics.length}
		<Section title={isTechno ? 'Echoes' : 'Metamagics'} count={m.metamagics.length}>
			<ul class="text-sm">
				{#each m.metamagics as x (x.id)}<li class="py-0.5">
						<ItemName id={x.id}>{x.name}</ItemName>{#if x.free}<span class="text-muted-foreground">
								(free)
							</span>{/if}
					</li>{/each}
			</ul>
		</Section>
	{/if}
</div>
