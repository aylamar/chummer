<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- What the character owns: equip, wireless, locations and notes for each item, free in play. -->
<script lang="ts">
	import type { Character, ListKind, LocationList } from '@chummer/engine';
	import { Button, Input } from '#lib/components/ui/index.ts';
	import type { Editor } from '../build/editor.svelte.ts';

	let { editor }: { editor: Editor } = $props();
	const doc = $derived(editor.doc);

	interface Item {
		id: string;
		name: string;
		extra?: string;
		equipped?: boolean;
		wirelessOn?: boolean;
		location?: string;
		notes?: string;
		depth: number;
	}
	interface Group {
		title: string;
		kind: ListKind;
		list?: LocationList;
		items: Item[];
		/** Whether the items can be equipped (cyberware is always in). */
		equip: boolean;
	}
	const gearRows = (gear: Character['gear'], depth = 0): Item[] =>
		gear.flatMap((g) => [{ ...g, depth }, ...gearRows(g.children, depth + 1)]);
	const groups = $derived<Group[]>([
		{
			title: 'Weapons',
			kind: 'weapon',
			list: 'weapons',
			equip: true,
			items: doc.weapons.filter((w) => w.category !== 'Unarmed').map((w) => ({ ...w, depth: 0 }))
		},
		{
			title: 'Armor',
			kind: 'armor',
			list: 'armor',
			equip: true,
			items: doc.armor.map((a) => ({ ...a, depth: 0 }))
		},
		{ title: 'Gear', kind: 'gear', list: 'gear', equip: true, items: gearRows(doc.gear) },
		{
			title: 'Cyberware and bioware',
			kind: 'cyberware',
			equip: false,
			items: doc.cyberware.map((c) => ({ ...c, equipped: undefined, depth: 0 }))
		},
		{
			title: 'Vehicles and drones',
			kind: 'vehicle',
			list: 'vehicles',
			equip: false,
			items: doc.vehicles.map((v) => ({ ...v, depth: 0 }))
		}
	]);
	let notesFor = $state('');
	let notesText = $state('');
	let newLocation = $state<Partial<Record<LocationList, string>>>({});
	const send = (cmd: Parameters<Editor['send']>[0][number]) => void editor.send([cmd]);
	// Port of the career screen's Fire button choices: single shot, bursts, full auto and
	// suppressive fire, by the modes the weapon allows.
	const shots = (modes: string[]) =>
		[
			{ n: 1, label: 'Single', ok: modes.includes('SS') || modes.includes('SA') },
			{ n: 3, label: 'Burst', ok: modes.includes('SA') || modes.includes('BF') },
			{ n: 6, label: 'Long burst', ok: modes.includes('BF') || modes.includes('FA') },
			{ n: 10, label: 'Full auto', ok: modes.includes('FA') },
			{ n: 20, label: 'Suppressive', ok: modes.includes('FA') }
		].filter((s) => s.ok);
	const flat = (list: Character['gear']): Character['gear'] =>
		list.flatMap((g) => [g, ...flat(g.children)]);
	const ammoStock = $derived(
		flat(doc.gear).filter((g) => g.category === 'Ammunition' && g.qty > 0)
	);
	let ammoChoice = $state<Record<string, string>>({});
	const sheetWeapon = (id: string) => editor.sheet.weapons.find((w) => w.id === id);
	const kindOf = (g: Group, id: string): ListKind =>
		g.kind === 'cyberware' && doc.cyberware.find((c) => c.id === id)?.kind === 'Bioware'
			? 'bioware'
			: g.kind;
</script>

<div class="space-y-6" data-testid="inventory">
	{#each groups as g (g.title)}
		<section class="space-y-2">
			<h3 class="font-semibold">{g.title}</h3>
			<ul class="divide-y">
				{#each g.items as it (it.id)}
					{@const kind = kindOf(g, it.id)}
					<li class="space-y-2 py-2" style="padding-left: {it.depth * 1}rem">
						<div class="flex flex-wrap items-center gap-x-4 gap-y-2">
							<span class="min-w-0 flex-1 font-medium">
								{it.name}{it.extra ? ` (${it.extra})` : ''}
								{#if it.location}
									<span class="block text-xs font-normal text-muted-foreground">
										{it.location}
									</span>
								{/if}
							</span>
							{#if g.equip && it.equipped !== undefined}
								<label class="flex items-center gap-1 text-sm">
									<input
										type="checkbox"
										checked={it.equipped}
										onchange={(e) =>
											send({
												type: 'updateItem',
												kind,
												id: it.id,
												equipped: e.currentTarget.checked
											})}
									/>
									Equipped<span class="sr-only">: {it.name}</span>
								</label>
							{/if}
							{#if it.wirelessOn !== undefined}
								<label class="flex items-center gap-1 text-sm">
									<input
										type="checkbox"
										checked={it.wirelessOn}
										onchange={(e) =>
											send({
												type: 'updateItem',
												kind,
												id: it.id,
												wirelessOn: e.currentTarget.checked
											})}
									/>
									Wireless<span class="sr-only">: {it.name}</span>
								</label>
							{/if}
							{#if g.list && it.depth === 0 && doc.locations[g.list].length}
								<select
									aria-label="Location of {it.name}"
									class="h-9 rounded-md border bg-background px-2 text-sm"
									value={it.location ?? ''}
									onchange={(e) =>
										send({ type: 'updateItem', kind, id: it.id, location: e.currentTarget.value })}
								>
									<option value="">No location</option>
									{#each doc.locations[g.list] as l (l)}
										<option value={l}>{l}</option>
									{/each}
								</select>
							{/if}
							<Button
								size="sm"
								variant="ghost"
								type="button"
								aria-label="Notes for {it.name}"
								aria-expanded={notesFor === it.id}
								onclick={() => {
									notesFor = notesFor === it.id ? '' : it.id;
									notesText = it.notes ?? '';
								}}
							>
								Notes{it.notes ? ' •' : ''}
							</Button>
						</div>
						{#if g.kind === 'weapon'}
							{@const sw = sheetWeapon(it.id)}
							{#if sw && sw.type === 'Ranged' && sw.capacity > 0}
								{@const clip = sw.clips[sw.activeClip]}
								<div class="flex flex-wrap items-center gap-2 text-sm" data-testid="ammo-{it.id}">
									<span class="font-medium tabular-nums" data-testid="rounds">
										{clip?.rounds ?? 0}/{sw.capacity}
									</span>
									<span class="text-muted-foreground">
										{clip?.ammo?.replace(/^Ammo: /, '') ?? (sw.requireAmmo ? 'Empty' : '')}
									</span>
									{#if sw.clips.length > 1}
										<select
											aria-label="Clip in use for {it.name}"
											class="h-9 rounded-md border bg-background px-2"
											value={sw.activeClip}
											onchange={(e) =>
												send({
													type: 'setActiveClip',
													id: it.id,
													clip: Number(e.currentTarget.value)
												})}
										>
											{#each sw.clips as c, i (i)}
												<option value={i}>Clip {i + 1}: {c.rounds}</option>
											{/each}
										</select>
									{/if}
									{#each shots(sw.modes) as s (s.n)}
										<Button
											size="sm"
											variant="outline"
											type="button"
											aria-label="Fire {s.label.toLowerCase()} ({s.n}) with {it.name}"
											disabled={(clip?.rounds ?? 0) < s.n || editor.busy}
											onclick={() => send({ type: 'fireWeapon', id: it.id, rounds: s.n })}
										>
											{s.label} ({s.n})
										</Button>
									{/each}
									{#if sw.requireAmmo}
										<select
											aria-label="Ammunition for {it.name}"
											class="h-9 max-w-48 rounded-md border bg-background px-2"
											bind:value={() => ammoChoice[it.id] ?? '', (v) => (ammoChoice[it.id] = v)}
										>
											<option value="">{clip?.ammo ? 'Same rounds' : 'Choose rounds'}</option>
											{#each ammoStock as a (a.id)}
												<option value={a.id}>{a.name} ({a.qty})</option>
											{/each}
										</select>
									{/if}
									<Button
										size="sm"
										type="button"
										aria-label="Reload {it.name}"
										disabled={editor.busy}
										onclick={() =>
											send({
												type: 'reloadWeapon',
												id: it.id,
												...(ammoChoice[it.id] ? { gearId: ammoChoice[it.id] } : {})
											})}
									>
										Reload
									</Button>
									{#if clip?.ammo}
										<Button
											size="sm"
											variant="ghost"
											type="button"
											aria-label="Unload {it.name}"
											onclick={() => send({ type: 'unloadWeapon', id: it.id })}
										>
											Unload
										</Button>
									{/if}
								</div>
							{/if}
						{/if}
						{#if notesFor === it.id}
							<form
								class="space-y-2"
								onsubmit={(e) => {
									e.preventDefault();
									send({ type: 'updateItem', kind, id: it.id, notes: notesText });
									notesFor = '';
								}}
							>
								<textarea
									aria-label="Notes for {it.name}"
									class="min-h-20 w-full rounded-md border bg-background px-3 py-2 text-sm"
									bind:value={notesText}></textarea>
								<Button size="sm" type="submit">Save notes</Button>
							</form>
						{/if}
					</li>
				{:else}
					<li class="py-2 text-sm text-muted-foreground">None.</li>
				{/each}
			</ul>
			{#if g.list}
				{@const list = g.list}
				<div class="flex flex-wrap items-center gap-2 text-sm">
					{#each doc.locations[list] as l (l)}
						<span class="rounded-full bg-muted px-2 py-1">
							{l}
							<button
								type="button"
								class="ml-1"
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
			{/if}
		</section>
	{/each}
</div>
