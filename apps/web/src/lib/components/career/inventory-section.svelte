<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	What the character owns, one compact row for each item. Opening a row shows everything that can
	be done with it: equip, wireless, fire and reload, damage, mods, location, notes and selling.
-->
<script lang="ts">
	import type { Character, ListKind, LocationList } from '@chummer/engine';
	import {
		Button,
		DisclosureRow,
		Input,
		Textarea,
		Select,
		type FieldEvent
	} from '#lib/components/ui/index.ts';
	import type { Editor } from '../build/editor.svelte.ts';
	import { GROUP_OVER } from '../item-groups.ts';
	import GroupByMenu from '../group-by-menu.svelte';
	import ItemGroups from '../item-groups.svelte';
	import { countTree, filterTree, matches } from '../search.ts';
	import { inventoryGroups, type Group, type Item } from './inventory.ts';
	import WeaponAmmo from '../weapon-ammo.svelte';
	import VehicleDetails from './vehicle-details.svelte';

	let {
		editor,
		query = '',
		only = 'all',
		onbuy
	}: {
		editor: Editor;
		query?: string;
		/** Show this section alone, in full. */
		only?: string;
		/** Open the shop, for something new or for an accessory or mod of an item. */
		onbuy: (kind: ListKind, parent?: { id: string; name: string }) => void;
	} = $props();
	const doc = $derived(editor.doc);
	const sheet = $derived(editor.sheet);
	const textOf = (it: Item) => `${it.name} ${it.extra ?? ''} ${it.location ?? ''}`;
	const searching = $derived(query.trim() !== '');
	const known = $derived(
		new Map(
			[...sheet.weapons, ...sheet.armor, ...sheet.gear, ...sheet.cyberware, ...sheet.vehicles].map(
				(it) => [it.id, it]
			)
		)
	);
	const groups = $derived(
		inventoryGroups(doc)
			.filter((g) => only === 'all' || g.id === only)
			.map((g) => ({
				...g,
				total: g.items.length,
				items: filterTree(
					// What only the rules know: the category of older items, and what is restricted.
					g.items.map((it): Item => ({
						...it,
						category: it.category ?? known.get(it.id)?.category,
						legality: known.get(it.id)?.legality
					})),
					query,
					(it) => `${it.name} ${it.extra ?? ''} ${it.location ?? ''}`
				)
			}))
			.filter((g) => !searching || g.items.length)
	);

	let opened = $state<Record<string, boolean>>({});
	let notesFor = $state('');
	let notesText = $state('');
	let sellPercent = $state<number | string>(50);
	let newLocation = $state<Partial<Record<LocationList, string>>>({});
	// The item that is being put in a location that does not exist yet.
	let filing = $state('');
	let filingName = $state('');
	const NEW_LOCATION = '/new/';
	const send = (cmd: Parameters<Editor['send']>[0][number]) => void editor.send([cmd]);
	const flat = (list: Character['gear']): Character['gear'] =>
		list.flatMap((g) => [g, ...flat(g.children)]);
	const ammoStock = $derived(
		flat(doc.gear).filter((g) => g.category === 'Ammunition' && g.qty > 0)
	);
	const weapons = $derived(new Map(sheet.weapons.map((w) => [w.id, w])));
	const vehicles = $derived(new Map(sheet.vehicles.map((v) => [v.id, v])));
	const armor = $derived(new Map(sheet.armor.map((a) => [a.id, a])));
	const usesAmmo = (id: string) => {
		const w = weapons.get(id);
		return w && w.type === 'Ranged' && w.capacity > 0 ? w : undefined;
	};

	const titleOf = (it: Item) =>
		`${it.name}${it.extra ? ` (${it.extra})` : ''}${it.rating ? ` R${it.rating}` : ''}${
			it.qty !== undefined && it.qty !== 1 ? ` ×${it.qty}` : ''
		}`;
	/** The state worth knowing without opening the row. */
	function summary(g: Group, it: Item, top: boolean): string {
		const w = g.id === 'weapon' ? weapons.get(it.id) : undefined;
		const v = g.id === 'vehicle' ? vehicles.get(it.id) : undefined;
		const a = g.id === 'armor' ? armor.get(it.id) : undefined;
		const loaded = usesAmmo(it.id);
		const inside = countTree(it.children);
		return [
			g.equip && it.equipped === false ? 'Not equipped' : '',
			w ? `Pool ${w.pool}` : '',
			w ? `DV ${w.damage}` : '',
			loaded ? `${loaded.clips[loaded.activeClip]?.rounds ?? 0}/${loaded.capacity} rounds` : '',
			a ? `Armor ${a.rating}` : '',
			v ? `Damage ${v.physicalCMFilled}/${v.physicalCM}` : '',
			it.wirelessOn ? 'Wireless on' : '',
			inside ? `${inside} inside` : '',
			it.notes ? 'Has notes' : '',
			top ? it.location : ''
		]
			.filter(Boolean)
			.join(' · ');
	}
</script>

{#snippet contents(g: Group, it: Item)}
	<ul class="divide-y rounded-lg border px-2" aria-label="Inside {it.name}">
		{#each it.children as c (c.id)}{@render row(g, c, false)}{/each}
	</ul>
{/snippet}

{#snippet row(g: Group, it: Item, top: boolean)}
	<!-- Only here because of something inside it: show that, not its own controls. -->
	{@const pathOnly = searching && opened[it.id] === undefined && !matches(query, textOf(it))}
	<DisclosureRow
		title={titleOf(it)}
		subtitle={summary(g, it, top)}
		muted={g.equip && it.equipped === false}
		bind:open={
			() => opened[it.id] ?? (searching && it.children.length > 0), (v) => (opened[it.id] = v)
		}
	>
		{#if pathOnly}
			{@render contents(g, it)}
		{:else}
			{#if (g.equip && it.equipped !== undefined) || it.wirelessOn !== undefined || (g.list && top)}
				<div class="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
					{#if g.equip && it.equipped !== undefined}
						<label class="flex min-h-9 items-center gap-2">
							<input
								type="checkbox"
								checked={it.equipped}
								onchange={(e) =>
									send({
										type: 'updateItem',
										kind: it.kind,
										id: it.id,
										equipped: e.currentTarget.checked
									})}
							/>
							Equipped<span class="sr-only">: {it.name}</span>
						</label>
					{/if}
					{#if it.wirelessOn !== undefined}
						<label class="flex min-h-9 items-center gap-2">
							<input
								type="checkbox"
								checked={it.wirelessOn}
								onchange={(e) =>
									send({
										type: 'updateItem',
										kind: it.kind,
										id: it.id,
										wirelessOn: e.currentTarget.checked
									})}
							/>
							Wireless<span class="sr-only">: {it.name}</span>
						</label>
					{/if}
					{#if g.list && top}
						{@const list = g.list}
						<!-- "New location…" is not a value: the handler puts the choice back. -->
						<Select
							aria-label="Location of {it.name}"
							class="h-9 max-w-full"
							bind:value={() => it.location ?? '', () => {}}
							onchange={(e: FieldEvent<HTMLSelectElement>) => {
								if (e.currentTarget.value === NEW_LOCATION) {
									e.currentTarget.value = it.location ?? '';
									filing = it.id;
									filingName = '';
								} else
									send({
										type: 'updateItem',
										kind: it.kind,
										id: it.id,
										location: e.currentTarget.value
									});
							}}
						>
							<option value="">No location</option>
							{#each doc.locations[g.list] as l (l)}
								<option value={l}>{l}</option>
							{/each}
							<option value={NEW_LOCATION}>New location…</option>
						</Select>
						{#if filing === it.id}
							<form
								class="flex gap-2"
								onsubmit={(e) => {
									e.preventDefault();
									const name = filingName.trim();
									if (!name) return;
									filing = '';
									void editor.send([
										...(doc.locations[list].includes(name)
											? []
											: [{ type: 'addLocation' as const, list, name }]),
										{ type: 'updateItem', kind: it.kind, id: it.id, location: name }
									]);
								}}
							>
								<Input
									class="h-9 w-40"
									placeholder="e.g. Safehouse"
									aria-label="New location for {it.name}"
									bind:value={filingName}
								/>
								<Button size="sm" variant="outline" type="submit">Put it there</Button>
							</form>
						{/if}
					{/if}
				</div>
			{/if}
			{#if g.id === 'weapon'}
				{@const w = weapons.get(it.id)}
				{@const sw = usesAmmo(it.id)}
				{#if w?.accessories.length}
					<p class="text-sm text-muted-foreground">Fitted: {w.accessories.join(', ')}</p>
				{/if}
				{#if sw}
					<WeaponAmmo weapon={sw} stock={ammoStock} busy={editor.busy} {send} />
				{/if}
			{:else if g.id === 'armor'}
				{@const mods = armor.get(it.id)?.mods ?? []}
				{#if mods.length}
					<p class="text-sm text-muted-foreground">Mods: {mods.join(', ')}</p>
				{/if}
			{:else if g.id === 'vehicle'}
				{@const v = vehicles.get(it.id)}
				{#if v}<VehicleDetails {editor} vehicle={v} />{/if}
			{/if}
			{#if it.children.length}{@render contents(g, it)}{/if}
			{#if notesFor === it.id}
				<form
					class="space-y-2"
					onsubmit={(e) => {
						e.preventDefault();
						send({ type: 'updateItem', kind: it.kind, id: it.id, notes: notesText });
						notesFor = '';
					}}
				>
					<Textarea aria-label="Notes for {it.name}" class="min-h-20" bind:value={notesText} />
					<div class="flex gap-2">
						<Button size="sm" type="submit">Save notes</Button>
						<Button size="sm" variant="ghost" type="button" onclick={() => (notesFor = '')}>
							Cancel
						</Button>
					</div>
				</form>
			{:else if it.notes}
				<p class="text-sm whitespace-pre-line text-muted-foreground">{it.notes}</p>
			{/if}
			<div class="flex flex-wrap items-center gap-2 text-sm">
				{#if top && g.fits}
					{@const fits = g.fits}
					<Button
						size="sm"
						variant="outline"
						type="button"
						aria-label="Buy {fits.label} for {it.name}"
						onclick={() => onbuy(fits.kind, { id: it.id, name: it.name })}
					>
						Buy {fits.label}
					</Button>
				{/if}
				{#if notesFor !== it.id}
					<Button
						size="sm"
						variant="outline"
						type="button"
						aria-label="Notes for {it.name}"
						onclick={() => {
							notesFor = it.id;
							notesText = it.notes ?? '';
						}}
					>
						{it.notes ? 'Edit notes' : 'Add notes'}
					</Button>
				{/if}
				{#if top}
					<span class="ml-auto flex items-center gap-1.5">
						<Button
							size="sm"
							variant="outline"
							type="button"
							aria-label="Sell {it.name}"
							disabled={editor.busy}
							onclick={() =>
								send({
									type: 'sell',
									kind: it.kind,
									id: it.id,
									percent: Number(sellPercent) || 0
								})}
						>
							Sell for
						</Button>
						<Input
							class="h-8 w-16 px-2"
							type="number"
							min="0"
							step="1"
							bind:value={sellPercent}
							aria-label="Sell for percent"
						/>
						% of cost
					</span>
				{/if}
			</div>
		{/if}
	</DisclosureRow>
{/snippet}

{#snippet rows(g: Group, items: Item[])}
	<ul class="divide-y">
		{#each items as it (it.id)}
			{@render row(g, it, true)}
		{:else}
			<li class="py-2 text-sm text-muted-foreground">None.</li>
		{/each}
	</ul>
{/snippet}

<div class="space-y-6" data-testid="inventory">
	{#if groups.some((g) => g.total > GROUP_OVER)}<GroupByMenu />{/if}
	{#each groups as g (g.id)}
		{@const grouped = g.total > GROUP_OVER && g.items.length > 0}
		<section class="space-y-1" aria-labelledby="inventory-{g.id}" data-testid="inventory-{g.id}">
			<div class="flex items-center justify-between gap-2">
				<h3 id="inventory-{g.id}" class="font-semibold">
					{g.title} <span class="font-normal text-muted-foreground">({g.total})</span>
				</h3>
				<div class="flex gap-2">
					{#each g.buy as b (b.kind)}
						<Button size="sm" variant="outline" type="button" onclick={() => onbuy(b.kind)}>
							Buy {b.label}
						</Button>
					{/each}
				</div>
			</div>
			{#if grouped}
				<ItemGroups kind={g.id} items={g.items} {searching}>
					{#snippet children(items: Item[])}{@render rows(g, items)}{/snippet}
				</ItemGroups>
			{:else}
				{@render rows(g, g.items)}
			{/if}
			{#if g.list && !searching && doc.locations[g.list].length}
				{@const list = g.list}
				<details class="text-sm">
					<summary class="cursor-pointer py-1 text-muted-foreground">
						Locations ({doc.locations[list].length})
					</summary>
					<div class="flex flex-wrap items-center gap-2 py-2">
						{#each doc.locations[list] as l (l)}
							<span class="flex items-center rounded-full bg-muted pl-3">
								{l}
								<button
									type="button"
									class="size-8"
									aria-label="Remove location {l}"
									onclick={() => send({ type: 'removeLocation', list, name: l })}
								>
									×
								</button>
							</span>
						{/each}
						<form
							class="flex gap-2"
							onsubmit={(e) => {
								e.preventDefault();
								const name = newLocation[list] ?? '';
								if (!name.trim()) return;
								send({ type: 'addLocation', list, name });
								newLocation[list] = '';
							}}
						>
							<Input
								class="h-9 w-40"
								placeholder="New location"
								aria-label="New {g.title.toLowerCase()} location"
								bind:value={() => newLocation[list] ?? '', (v) => (newLocation[list] = v)}
							/>
							<Button size="sm" variant="outline" type="submit">Add location</Button>
						</form>
					</div>
				</details>
			{/if}
		</section>
	{/each}
</div>
