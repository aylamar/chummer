<script lang="ts">
	import type { Sheet, SheetGear, SheetWare, SheetWeapon } from '@chummer/engine';
	import PoolRow from './pool-row.svelte';
	import Section from './section.svelte';

	let { sheet }: { sheet: Sheet } = $props();

	/** Group items by their location, unfiled items first. */
	function byLocation<T extends { location?: string }>(items: T[]): [string, T[]][] {
		const groups: Record<string, T[]> = {};
		for (const it of items) {
			const key = it.location || '';
			(groups[key] ??= []).push(it);
		}
		return Object.entries(groups).sort(([a], [b]) =>
			a === '' ? -1 : b === '' ? 1 : a.localeCompare(b)
		);
	}
	const weaponDetail = (w: SheetWeapon) =>
		[
			`DV ${w.damage}`,
			`AP ${w.ap}`,
			w.type === 'Ranged' ? w.mode : `Reach ${w.reach}`,
			w.type === 'Ranged' && w.rc ? `RC ${w.rc}` : '',
			`Acc ${w.accuracy}`,
			w.type === 'Ranged' && w.ammo ? `Ammo ${w.ammo}` : ''
		]
			.filter(Boolean)
			.join(' · ');
	const nuyen = (n: number) => `${n.toLocaleString('en-US')}¥`;
	// Range bands as Chummer shows them: each band starts one metre past the last.
	const rangeText = (r: NonNullable<SheetWeapon['ranges']>) =>
		[
			['S', Math.max(0, r.min), r.short],
			['M', r.short + 1, r.medium],
			['L', r.medium + 1, r.long],
			['E', r.long + 1, r.extreme]
		]
			.filter(([, , to]) => (to as number) >= 0)
			.map(([k, from, to]) => `${k} ${from}–${to}`)
			.join(' · ');
	const loaded = (w: SheetWeapon) => {
		const c = w.clips[w.activeClip];
		if (!c || (!c.rounds && !c.ammo)) return '';
		return `Loaded ${c.rounds}/${w.capacity}${c.ammo ? ` ${c.ammo.replace(/^Ammo: /, '')}` : ''}`;
	};
</script>

{#snippet gearList(items: SheetGear[], depth: number)}
	{#each items as g (g.id)}
		<li class="py-1" style:padding-left="{depth * 0.75}rem">
			<span class={depth ? 'text-muted-foreground' : ''}>
				{g.name}{g.extra ? ` (${g.extra})` : ''}{g.rating ? ` R${g.rating}` : ''}{g.qty !== 1
					? ` ×${g.qty}`
					: ''}
			</span>
		</li>
		{#if g.children.length}{@render gearList(g.children, depth + 1)}{/if}
	{/each}
{/snippet}

{#snippet wareList(items: SheetWare[], depth: number)}
	{#each items as w (w.id)}
		<li class="flex justify-between gap-2 py-1" style:padding-left="{depth * 0.75}rem">
			<span class={depth ? 'text-muted-foreground' : ''}>
				{w.name}{w.extra ? ` (${w.extra})` : ''}{w.rating ? ` R${w.rating}` : ''}{w.location
					? ` (${w.location})`
					: ''}
				{#if !depth}<span class="text-xs text-muted-foreground">{w.grade}</span>{/if}
			</span>
			{#if !depth}<span class="shrink-0 text-muted-foreground tabular-nums">
					{w.essence} ESS
				</span>{/if}
		</li>
		{#if w.children.length}{@render wareList(w.children, depth + 1)}{/if}
	{/each}
{/snippet}

<div class="grid gap-4 md:grid-cols-2">
	{#if sheet.weapons.length}
		<Section title="Weapons" count={sheet.weapons.length}>
			<div data-testid="weapons">
				{#each byLocation(sheet.weapons) as [location, list] (location)}
					{#if location}<p class="mt-2 text-xs font-medium text-muted-foreground">
							{location}
						</p>{/if}
					{#each list as w (w.id)}
						<PoolRow name={w.name} pool={w.pool} breakdown={w.breakdown} detail={weaponDetail(w)}>
							{#if w.ranges}
								<p class="mt-1 text-muted-foreground">
									Range ({w.ranges.category}) {rangeText(w.ranges)}
								</p>
							{/if}
							{#if loaded(w)}<p class="mt-1">{loaded(w)}</p>{/if}
							{#if w.accessories.length}
								<p class="mt-1 text-muted-foreground">{w.accessories.join(', ')}</p>
							{/if}
						</PoolRow>
					{/each}
				{/each}
			</div>
		</Section>
	{/if}

	{#if sheet.armor.length}
		<Section title="Armor" count={sheet.armor.length}>
			<ul class="text-sm">
				{#each byLocation(sheet.armor) as [location, list] (location)}
					{#if location}<li class="mt-2 text-xs font-medium text-muted-foreground">
							{location}
						</li>{/if}
					{#each list as a (a.id)}
						<li class="flex justify-between gap-2 py-1">
							<span class={a.equipped ? '' : 'text-muted-foreground'}>
								{a.name}{a.mods.length ? ` (${a.mods.join(', ')})` : ''}
							</span>
							<span class="tabular-nums">{a.rating}{a.equipped ? '' : ' (off)'}</span>
						</li>
					{/each}
				{/each}
			</ul>
		</Section>
	{/if}

	{#if sheet.cyberware.length}
		<Section title="Cyberware and bioware" count={sheet.cyberware.length}>
			<ul class="text-sm" data-testid="cyberware">{@render wareList(sheet.cyberware, 0)}</ul>
		</Section>
	{/if}

	{#if sheet.gear.length}
		<Section title="Gear" count={sheet.gear.length}>
			<ul class="text-sm">
				{#each byLocation(sheet.gear) as [location, list] (location)}
					{#if location}<li class="mt-2 text-xs font-medium text-muted-foreground">
							{location}
						</li>{/if}
					{@render gearList(list, 0)}
				{/each}
			</ul>
		</Section>
	{/if}

	{#if sheet.matrixDevices.length}
		<Section title="Matrix devices" count={sheet.matrixDevices.length}>
			<ul class="space-y-2 text-sm" data-testid="matrix">
				{#each sheet.matrixDevices as d (d.id)}
					<li class="border-b pb-2 last:border-b-0">
						<p class="font-medium">
							{d.name}{d.active ? ' (active)' : ''}{d.homeNode ? ' (home node)' : ''}
						</p>
						<p class="text-xs text-muted-foreground tabular-nums">
							DR {d.deviceRating} · A {d.attack} · S {d.sleaze} · DP {d.dataProcessing} · F {d.firewall}
							· Programs {d.programs}/{d.programLimit}{d.overclocked ? ' · Overclocked' : ''}
						</p>
						<p class="text-xs tabular-nums">Matrix monitor {d.matrixCMFilled}/{d.matrixCM}</p>
					</li>
				{/each}
			</ul>
		</Section>
	{/if}

	{#if sheet.vehicles.length}
		<Section title="Vehicles and drones" count={sheet.vehicles.length}>
			<div class="space-y-3 text-sm">
				{#each sheet.vehicles as v (v.id)}
					<div class="border-b pb-2 last:border-b-0">
						<p class="font-medium">{v.name}</p>
						<p class="text-xs text-muted-foreground tabular-nums">
							Handling {v.handling} · Speed {v.speed} · Accel {v.accel} · Body {v.body} · Armor {v.armor}
							· Pilot {v.pilot} · Sensor {v.sensor}{v.seats && v.seats !== '0'
								? ` · Seats ${v.seats}`
								: ''}
						</p>
						<p class="text-xs tabular-nums">
							Condition {v.physicalCMFilled}/{v.physicalCM} · Matrix {v.matrixCMFilled}/{v.matrixCM}
							· DR {v.deviceRating}
						</p>
						{#if v.autosofts.length}
							<p class="text-xs">
								Autosofts: {v.autosofts
									.map((a) => `${a.name} ${a.rating} (pool ${a.pool})`)
									.join(', ')}
							</p>
						{/if}
						{#if v.mods.length}<p class="text-xs">Mods: {v.mods.join(', ')}</p>{/if}
						{#each v.weapons as w (w.id)}
							<p class="text-xs">{w.name}: {weaponDetail(w)}</p>
						{/each}
					</div>
				{/each}
			</div>
		</Section>
	{/if}

	{#if sheet.lifestyles.length}
		<Section title="Lifestyles" count={sheet.lifestyles.length}>
			<ul class="text-sm">
				{#each sheet.lifestyles as l (l.id)}
					<li class="flex justify-between gap-2 py-1">
						<span>
							{l.name}{l.baseLifestyle && l.baseLifestyle !== l.name ? ` (${l.baseLifestyle})` : ''}
						</span>
						<span class="text-muted-foreground tabular-nums">
							{l.months} mo · {nuyen(l.cost)}/mo
						</span>
					</li>
				{/each}
			</ul>
		</Section>
	{/if}
</div>
