<script lang="ts">
	import { nuyen } from '#lib/rules/numbers.ts';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import type {
		AnyCommand,
		DrugStats,
		Formula,
		MatrixDevice,
		Sheet,
		SheetArmor,
		SheetGear,
		SheetVehicle,
		SheetWare,
		SheetWeapon
	} from '@chummer/engine';
	import { Button, FilterBar } from '#lib/components/ui/index.ts';
	import { ask } from '../ui/confirm.svelte.ts';
	import Stepper from '../build/stepper.svelte';
	import { isConsumable } from '#lib/consumables.ts';
	import { attackRequest, sheetAttack } from '#lib/rules/attack.ts';
	import { HOT_SIM } from '#lib/rules/play.ts';
	import { GROUP_OVER } from '../item-groups.ts';
	import GroupByMenu from '../group-by-menu.svelte';
	import ItemGroups from '../item-groups.svelte';
	import { countTree, filterTree, matches } from '../search.ts';
	import ExplainedValue from '../formula/explained-value.svelte';
	import { explained, priced, type Detail } from '../formula/formula.svelte.ts';
	import WeaponAmmo from '../weapon-ammo.svelte';
	import ItemName from './item-name.svelte';
	import PoolRow from './pool-row.svelte';
	import Section from './section.svelte';
	import { getSheetActions } from './sheet-actions.svelte.ts';

	/** A stat of a vehicle or device: its label, value and formulas. */
	type Stat = [string, string | number, Formula[] | undefined];

	let { sheet }: { sheet: Sheet } = $props();
	const getActions = getSheetActions();

	const actions = $derived(getActions?.());
	const penalties = $derived({
		wounds: sheet.derived.woundModifier,
		sustaining: sheet.sustainingPenalty
	});
	const willpower = $derived(sheet.attributes.find((a) => a.abbrev === 'WIL')?.totalValue);
	const flat = (list: SheetGear[]): SheetGear[] => list.flatMap((g) => [g, ...flat(g.children)]);
	const ammoStock = $derived(
		flat(sheet.gear).filter((g) => g.category === 'Ammunition' && g.qty > 0)
	);

	let query = $state('');
	const searching = $derived(query.trim() !== '');
	const gearText = (g: SheetGear) => `${g.name} ${g.extra ?? ''} ${g.location ?? ''}`;
	const wareText = (w: SheetWare) => `${w.name} ${w.extra ?? ''} ${w.location ?? ''} ${w.grade}`;
	const shown = $derived({
		weapons: sheet.weapons.filter((w) =>
			matches(query, w.name, w.location, w.damage, ...w.accessories)
		),
		armor: sheet.armor.filter((a) => matches(query, a.name, a.location, ...a.mods)),
		cyberware: filterTree(sheet.cyberware, query, wareText),
		matrixDevices: sheet.matrixDevices.filter((d) => matches(query, d.name)),
		vehicles: sheet.vehicles.filter((v) =>
			matches(query, v.name, ...v.mods, ...v.weapons.map((w) => w.name))
		),
		gear: filterTree(sheet.gear, query, gearText),
		drugs: sheet.drugs.filter((d) => matches(query, d.name)),
		lifestyles: sheet.lifestyles.filter((l) => matches(query, l.name, l.baseLifestyle))
	});
	// Worth a search box: more than fits on a screen or two.
	const total = $derived(
		sheet.weapons.length +
			sheet.armor.length +
			sheet.vehicles.length +
			sheet.drugs.length +
			countTree(sheet.cyberware) +
			countTree(sheet.gear)
	);
	const nothing = $derived(Object.values(shown).every((list) => !list.length));
	const vehicleExtras = (v: Sheet['vehicles'][number]) => [
		...v.weapons.map((w) => w.name),
		...v.mods,
		...v.autosofts.map((a) => a.name)
	];
	const gearName = (g: SheetGear) =>
		`${g.name}${g.extra ? ` (${g.extra})` : ''}${g.rating ? ` R${g.rating}` : ''}${
			g.qty !== 1 ? ` ×${g.qty}` : ''
		}`;
	const wareName = (w: SheetWare) =>
		`${w.name}${w.extra ? ` (${w.extra})` : ''}${w.rating ? ` R${w.rating}` : ''}${
			w.location ? ` (${w.location})` : ''
		}`;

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
	const weaponDetail = (w: SheetWeapon): Detail[] => {
		const f = w.formulas;
		const list: Detail[] = [
			{ label: 'DV', value: w.damage, formula: f.damage },
			{ label: 'AP', value: w.ap, formula: f.ap }
		];
		if (w.type !== 'Ranged') list.push({ label: 'Reach', value: w.reach });
		else {
			if (w.mode) list.push({ label: '', value: w.mode });
			if (w.rc) list.push({ label: 'RC', value: w.rc, formula: f.rc });
		}
		list.push({ label: 'Acc', value: w.accuracy, formula: f.accuracy });
		if (w.type === 'Ranged' && w.ammo) list.push({ label: 'Ammo', value: w.ammo });
		return list;
	};
	const left = (n: number) => (n > 0 ? `You will have ${n} left.` : 'That is the last one.');
	const use = (g: SheetGear) => {
		const max = Math.max(1, Math.ceil(g.qty));
		ask(
			{
				title: `Use ${g.name}?`,
				text: max > 1 ? `You have ${g.qty}.` : left(0),
				action: 'Use',
				destructive: false,
				count: { label: 'How many', max }
			},
			(count) => void actions?.send({ type: 'useGear', id: g.id, count })
		);
	};
	const takeDose = (d: DrugStats) =>
		ask(
			{
				title: `Take a dose of ${d.name}?`,
				text: `${left(d.qty - 1)} Its effects count on the sheet until you choose Wore off.`,
				action: 'Take a dose',
				destructive: false
			},
			() => void actions?.send({ type: 'useDose', id: d.id })
		);
	const equip = (kind: 'weapon' | 'armor', it: { id: string; equipped: boolean }) =>
		void actions?.send({ type: 'updateItem', kind, id: it.id, equipped: !it.equipped });
	const essence = (w: SheetWare) => (w.formula ? [w.formula] : []);
	const vehicleStats = (v: SheetVehicle): Stat[] => {
		const f = v.formulas;
		return [
			['Handling', v.handling, f.handling],
			['Speed', v.speed, f.speed],
			['Accel', v.accel, f.accel],
			['Body', v.body, f.body],
			['Armor', v.armor, f.armor],
			['Pilot', v.pilot, f.pilot],
			['Sensor', v.sensor, f.sensor],
			...(v.seats && v.seats !== '0' ? [['Seats', v.seats, f.seats] as Stat] : [])
		];
	};
	const deviceStats = (d: MatrixDevice): Stat[] => {
		const f = d.formulas;
		return [
			['DR', d.deviceRating, f.deviceRating],
			['A', d.attack, f.attack],
			['S', d.sleaze, f.sleaze],
			['DP', d.dataProcessing, f.dataProcessing],
			['F', d.firewall, f.firewall],
			['Programs', `${d.programs}/${d.programLimit}`, f.programLimit]
		];
	};
	const FIRED_BY = { Manual: 'by hand', Remote: 'remotely', Pilot: 'by its Pilot' } as const;
	const short = { day: 'day', week: 'wk', month: 'mo' } as const;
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

<!--
	What is inside an item: one line of names that opens into the full list. Items nest, so styles for
	an open one follow its own summary (`[open]>summary`), not any open item around it.
-->
{#snippet inside(names: string[], count: number)}
	<span
		class="flex min-w-0 items-baseline gap-1 text-xs text-muted-foreground [[open]>summary_&]:hidden"
	>
		<span class="min-w-0 truncate">{names.join(', ')}</span>
		<span class="shrink-0">({count})</span>
	</span>
{/snippet}

<!-- A summary cannot hold a button, so an item that opens has its link inside. -->
{#snippet about(id: string, name: string)}
	<li class="py-1"><ItemName {id}>What {name} does</ItemName></li>
{/snippet}

{#snippet equipButton(kind: 'weapon' | 'armor', it: SheetWeapon | SheetArmor)}
	<Button
		size="sm"
		variant="outline"
		aria-label="{it.equipped ? 'Unequip' : 'Equip'} {it.name}"
		disabled={actions?.busy}
		onclick={() => equip(kind, it)}
	>
		{it.equipped ? 'Unequip' : 'Equip'}
	</Button>
{/snippet}

<!-- Things are used up in play. While the character is built, their number is what is bought. -->
{#snippet useButton(g: SheetGear)}
	{#if actions && sheet.created && g.qty > 0 && isConsumable(g)}
		<Button
			size="sm"
			variant="outline"
			aria-label="Use {g.name}"
			aria-haspopup="dialog"
			disabled={actions.busy}
			onclick={() => use(g)}
		>
			Use
		</Button>
	{/if}
{/snippet}

{#snippet gearList(items: SheetGear[])}
	{#each items as g (g.id)}
		<li class="py-1">
			{#if g.children.length}
				<details open={searching}>
					<summary class="cursor-pointer list-none">
						<span class="flex items-start gap-1">
							<ChevronRightIcon
								class="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform [[open]>summary_&]:rotate-90"
								aria-hidden="true"
							/>
							<span class="min-w-0">
								{gearName(g)}
								{@render inside(g.children.map(gearName), countTree(g.children))}
							</span>
						</span>
					</summary>
					<ul class="ml-2 border-l pl-3 text-muted-foreground">
						{@render about(g.id, g.name)}
						{#if isConsumable(g)}<li class="py-1">{@render useButton(g)}</li>{/if}
						{@render gearList(g.children)}
					</ul>
				</details>
			{:else}
				<span class="flex items-center justify-between gap-2">
					<span class="min-w-0"><ItemName id={g.id}>{gearName(g)}</ItemName></span>
					{@render useButton(g)}
				</span>
			{/if}
		</li>
	{/each}
{/snippet}

{#snippet stats(name: string, list: Stat[])}
	{#each list as [label, value, formulas], i (label)}{i ? ' · ' : ''}{label}
		<ExplainedValue title="{name}: {label}" {value} {formulas} />{/each}
{/snippet}

{#snippet wareLine(w: SheetWare, top: boolean, link: boolean)}
	<span class="flex min-w-0 flex-1 justify-between gap-2">
		<span class="min-w-0">
			{#if link}<ItemName id={w.id}>{wareName(w)}</ItemName>{:else}{wareName(w)}{/if}
			{#if top}<span class="text-xs text-muted-foreground">{w.grade}</span>{/if}
		</span>
		{#if top}
			<span class="shrink-0 text-muted-foreground tabular-nums">
				{#if link}
					<ExplainedValue title="{w.name}: Essence" value={w.essence} formulas={essence(w)} /> ESS
				{:else}
					<span {...explained(`${w.name}: Essence`, essence(w))}>{w.essence} ESS</span>
				{/if}
			</span>
		{/if}
	</span>
{/snippet}

{#snippet wareList(items: SheetWare[], top: boolean)}
	{#each items as w (w.id)}
		<li class="py-1">
			{#if w.children.length}
				<details open={searching}>
					<summary class="cursor-pointer list-none">
						<span class="flex items-start gap-1">
							<ChevronRightIcon
								class="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform [[open]>summary_&]:rotate-90"
								aria-hidden="true"
							/>
							<span class="min-w-0 flex-1">
								{@render wareLine(w, top, false)}
								{@render inside(w.children.map(wareName), countTree(w.children))}
							</span>
						</span>
					</summary>
					<ul class="ml-2 border-l pl-3 text-muted-foreground">
						{@render about(w.id, w.name)}
						{#if top && w.formula}
							<li class="py-1">
								Essence
								<ExplainedValue title="{w.name}: Essence" value={w.essence} formulas={essence(w)} />
							</li>
						{/if}
						{@render wareList(w.children, false)}
					</ul>
				</details>
			{:else}
				{@render wareLine(w, top, true)}
			{/if}
		</li>
	{/each}
{/snippet}

{#snippet weaponList(list: SheetWeapon[])}
	{#each list as w (w.id)}
		<PoolRow
			name={w.name}
			pool={w.pool}
			breakdown={w.breakdown}
			detail={w.equipped
				? weaponDetail(w)
				: [{ label: 'Not equipped', value: '' }, ...weaponDetail(w)]}
			roll={attackRequest(
				sheetAttack(w, penalties, willpower),
				actions && w.capacity > 0
					? (rounds) => void actions.send({ type: 'fireWeapon', id: w.id, rounds })
					: undefined
			)}
		>
			{#if w.ranges}
				<p class="mt-1 text-muted-foreground">
					Range ({w.ranges.category}) {rangeText(w.ranges)}
				</p>
			{/if}
			{#if actions && w.type === 'Ranged' && w.capacity > 0}
				<div class="mt-2">
					<WeaponAmmo
						weapon={w}
						stock={ammoStock}
						busy={actions.busy}
						send={(cmd: AnyCommand) => void actions.send(cmd)}
					/>
				</div>
			{:else if loaded(w)}<p class="mt-1">{loaded(w)}</p>{/if}
			{#if w.accessories.length}
				<p class="mt-1 text-muted-foreground">{w.accessories.join(', ')}</p>
			{/if}
			{#if !w.natural}
				<div class="mt-2 flex flex-wrap items-center justify-between gap-2">
					<ItemName id={w.id}>About {w.name}</ItemName>
					<!-- Unarmed attacks come with the body: they cannot be put away. -->
					{#if actions && w.category !== 'Unarmed'}{@render equipButton('weapon', w)}{/if}
				</div>
			{/if}
		</PoolRow>
	{/each}
{/snippet}

{#snippet armorList(list: SheetArmor[])}
	{#each list as a (a.id)}
		<li class="flex items-center gap-2 py-1">
			<span class="min-w-0 flex-1 {a.equipped ? '' : 'text-muted-foreground'}">
				<ItemName id={a.id}>
					{a.name}{a.mods.length ? ` (${a.mods.join(', ')})` : ''}
				</ItemName>
			</span>
			<span class="tabular-nums">
				{a.equipped ? '' : 'Not equipped · '}<ExplainedValue
					title="{a.name}: Armor"
					value={a.rating}
					formulas={a.formula.parts.length > 1 ? [a.formula] : []}
				/>
			</span>
			{#if actions}{@render equipButton('armor', a)}{/if}
		</li>
	{/each}
{/snippet}

{#snippet vehicleMonitor(v: SheetVehicle, track: 'physical' | 'matrix')}
	{@const label = track === 'physical' ? 'Damage' : 'Matrix damage'}
	{@const boxes = track === 'physical' ? v.physicalCM : v.matrixCM}
	<div class="flex items-center gap-1.5">
		<!-- On a phone the two are under each other, with their buttons lined up. -->
		<span class="max-sm:w-22">{label}</span>
		<Stepper
			compact
			label="{label} on {v.name}"
			value={actions?.vehicleDamage(v, track) ?? 0}
			max={boxes}
			onchange={(n: number) => void actions?.setVehicleDamage(v.id, track, n)}
		>
			{#snippet after()}/<ExplainedValue
					title="{v.name}: {label}"
					value={boxes}
					formulas={track === 'physical' ? v.formulas.physicalCM : v.formulas.matrixCM}
				/>{/snippet}
		</Stepper>
	</div>
{/snippet}

{#snippet vehicleList(list: SheetVehicle[])}
	<div class="space-y-3 text-sm">
		{#each list as v (v.id)}
			<div class="border-b pb-2 last:border-b-0">
				<p class="font-medium"><ItemName id={v.id}>{v.name}</ItemName></p>
				<p class="text-xs text-muted-foreground tabular-nums">
					{@render stats(v.name, vehicleStats(v))}
				</p>
				{#if actions}
					<div class="my-1 flex flex-wrap items-center gap-x-4 gap-y-3 text-xs tabular-nums">
						{@render vehicleMonitor(v, 'physical')}
						{@render vehicleMonitor(v, 'matrix')}
						<p>{@render stats(v.name, [['DR', v.deviceRating, v.formulas.deviceRating]])}</p>
					</div>
				{:else}
					<p class="text-xs tabular-nums">
						{@render stats(v.name, [
							['Damage', `${v.physicalCMFilled}/${v.physicalCM}`, v.formulas.physicalCM],
							['Matrix damage', `${v.matrixCMFilled}/${v.matrixCM}`, v.formulas.matrixCM],
							['DR', v.deviceRating, v.formulas.deviceRating]
						])}
					</p>
				{/if}
				{#if vehicleExtras(v).length}
					<details class="mt-1" open={searching}>
						<summary class="flex cursor-pointer list-none items-center gap-1 text-xs">
							<ChevronRightIcon
								class="size-4 shrink-0 text-muted-foreground transition-transform [[open]>summary_&]:rotate-90"
								aria-hidden="true"
							/>
							<span class="hidden [[open]>summary_&]:inline">Weapons, mods and autosofts</span>
							{@render inside(vehicleExtras(v), vehicleExtras(v).length)}
						</summary>
						<div class="mt-1 space-y-1 pl-5">
							{#if v.autosofts.length}
								<p class="text-xs">
									Autosofts: {v.autosofts
										.map((a) => `${a.name} ${a.rating} (pool ${a.pool})`)
										.join(', ')}
								</p>
							{/if}
							{#if v.mods.length}<p class="text-xs">Mods: {v.mods.join(', ')}</p>{/if}
							{#each v.weapons as w (w.id)}
								{#each w.operations ?? [] as way (way.by)}
									<PoolRow
										name="{w.name}, {FIRED_BY[way.by]}"
										pool={way.pool}
										breakdown={way.breakdown}
										detail={weaponDetail(w)}
										roll={{
											...attackRequest(
												sheetAttack(
													{ ...w, ...way },
													way.by === 'Pilot' ? { wounds: 0, sustaining: 0 } : penalties,
													way.by === 'Pilot' ? undefined : willpower
												)
											),
											...(way.by === 'Remote' ? { presets: [HOT_SIM] } : {})
										}}
									/>
								{/each}
							{/each}
						</div>
					</details>
				{/if}
			</div>
		{/each}
	</div>
{/snippet}

{#if total > 15}
	<div class="mb-4"><FilterBar bind:query label="Search gear" /></div>
	{#if searching && nothing}
		<p class="text-sm text-muted-foreground">Nothing matches the search.</p>
	{/if}
{/if}
{#if [sheet.weapons, sheet.armor, sheet.cyberware, sheet.vehicles, sheet.gear].some((l) => l.length > GROUP_OVER)}
	<div class="mb-4"><GroupByMenu /></div>
{/if}
<div class="gap-4 md:columns-2">
	{#if shown.weapons.length}
		<Section class="mb-4 break-inside-avoid" title="Weapons" count={sheet.weapons.length}>
			<div data-testid="weapons">
				{#if sheet.weapons.length > GROUP_OVER}
					<ItemGroups kind="weapon" items={shown.weapons} {searching} startOpen>
						{#snippet children(items: SheetWeapon[])}{@render weaponList(items)}{/snippet}
					</ItemGroups>
				{:else}
					{#each byLocation(shown.weapons) as [location, list] (location)}
						{#if location}<p class="mt-2 text-xs font-medium text-muted-foreground">
								{location}
							</p>{/if}
						{@render weaponList(list)}
					{/each}
				{/if}
			</div>
		</Section>
	{/if}

	{#if shown.armor.length}
		<Section class="mb-4 break-inside-avoid" title="Armor" count={sheet.armor.length}>
			{#if sheet.armor.length > GROUP_OVER}
				<ItemGroups kind="armor" items={shown.armor} {searching}>
					{#snippet children(items: SheetArmor[])}<ul class="text-sm">
							{@render armorList(items)}
						</ul>{/snippet}
				</ItemGroups>
			{:else}
				<ul class="text-sm">
					{#each byLocation(shown.armor) as [location, list] (location)}
						{#if location}<li class="mt-2 text-xs font-medium text-muted-foreground">
								{location}
							</li>{/if}
						{@render armorList(list)}
					{/each}
				</ul>
			{/if}
		</Section>
	{/if}

	{#if shown.cyberware.length}
		<Section
			class="mb-4 break-inside-avoid"
			title="Cyberware and bioware"
			count={sheet.cyberware.length}
		>
			<div data-testid="cyberware">
				{#if sheet.cyberware.length > GROUP_OVER}
					<ItemGroups kind="ware" items={shown.cyberware} {searching}>
						{#snippet children(items: SheetWare[])}
							<ul class="text-sm">{@render wareList(items, true)}</ul>
						{/snippet}
					</ItemGroups>
				{:else}
					<ul class="text-sm">{@render wareList(shown.cyberware, true)}</ul>
				{/if}
			</div>
		</Section>
	{/if}

	{#if shown.matrixDevices.length}
		<Section
			class="mb-4 break-inside-avoid"
			title="Matrix devices"
			count={sheet.matrixDevices.length}
		>
			<ul class="space-y-2 text-sm" data-testid="matrix">
				{#each shown.matrixDevices as d (d.id)}
					<li class="border-b pb-2 last:border-b-0">
						<p class="font-medium">
							{d.name}{d.active ? ' (active)' : ''}{d.homeNode ? ' (home node)' : ''}
						</p>
						<p class="text-xs text-muted-foreground tabular-nums">
							{@render stats(d.name, deviceStats(d))}{d.overclocked ? ' · Overclocked' : ''}
						</p>
						<p class="text-xs tabular-nums">
							{@render stats(d.name, [
								['Matrix damage', `${d.matrixCMFilled}/${d.matrixCM}`, d.formulas.matrixCM]
							])}
						</p>
					</li>
				{/each}
			</ul>
		</Section>
	{/if}

	{#if shown.vehicles.length}
		<Section
			class="mb-4 break-inside-avoid"
			title="Vehicles and drones"
			count={sheet.vehicles.length}
		>
			{#if sheet.vehicles.length > GROUP_OVER}
				<ItemGroups kind="vehicle" items={shown.vehicles} {searching}>
					{#snippet children(items: SheetVehicle[])}{@render vehicleList(items)}{/snippet}
				</ItemGroups>
			{:else}
				{@render vehicleList(shown.vehicles)}
			{/if}
		</Section>
	{/if}

	{#if shown.gear.length}
		<Section class="mb-4 break-inside-avoid" title="Gear" count={sheet.gear.length}>
			{#if sheet.gear.length > GROUP_OVER}
				<ItemGroups kind="gear" items={shown.gear} {searching}>
					{#snippet children(items: SheetGear[])}<ul class="text-sm">
							{@render gearList(items)}
						</ul>{/snippet}
				</ItemGroups>
			{:else}
				<ul class="text-sm">
					{#each byLocation(shown.gear) as [location, list] (location)}
						{#if location}<li class="mt-2 text-xs font-medium text-muted-foreground">
								{location}
							</li>{/if}
						{@render gearList(list)}
					{/each}
				</ul>
			{/if}
		</Section>
	{/if}

	{#if shown.drugs.length}
		<Section class="mb-4 break-inside-avoid" title="Drugs" count={sheet.drugs.length}>
			<ul class="text-sm" data-testid="sheet-drugs">
				{#each shown.drugs as d (d.id)}
					<li class="flex items-center gap-2 py-1">
						<span class="min-w-0 flex-1">
							<ItemName id={d.id}>{d.name}</ItemName>
							<span class="block text-xs text-muted-foreground tabular-nums">
								{d.qty}
								{d.qty === 1 ? 'dose' : 'doses'} · {d.grade}{d.active ? ' · In effect' : ''}
							</span>
						</span>
						{#if actions && sheet.created}
							{#if d.active}
								<Button
									size="sm"
									variant="ghost"
									aria-label="{d.name} wore off"
									disabled={actions.busy}
									onclick={() =>
										void actions.send({ type: 'setDrugActive', id: d.id, active: false })}
								>
									Wore off
								</Button>
							{/if}
							<Button
								size="sm"
								variant="outline"
								aria-label="Take a dose of {d.name}"
								aria-haspopup="dialog"
								blocked={d.qty < 1 && 'No doses left'}
								disabled={actions.busy}
								onclick={() => takeDose(d)}
							>
								Take a dose
							</Button>
						{/if}
					</li>
				{/each}
			</ul>
		</Section>
	{/if}

	{#if shown.lifestyles.length}
		<Section class="mb-4 break-inside-avoid" title="Lifestyles" count={sheet.lifestyles.length}>
			<ul class="text-sm">
				{#each shown.lifestyles as l (l.id)}
					<li class="flex justify-between gap-2 py-1">
						<span>
							{l.name}{l.baseLifestyle && l.baseLifestyle !== l.name ? ` (${l.baseLifestyle})` : ''}
						</span>
						<span class="text-muted-foreground tabular-nums">
							{l.months}
							{short[l.increment]} ·
							<ExplainedValue
								title="{l.name}: Cost"
								value="{nuyen(l.cost)}/{short[l.increment]}"
								formulas={priced(l.formula)}
							/>
						</span>
					</li>
				{/each}
			</ul>
		</Section>
	{/if}
</div>
