<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- The builder's Gear tab: search and section chips over what the character buys, as in play. -->
<script lang="ts">
	import type { ListKind } from '@chummer/engine';
	import { nuyen } from '#lib/rules/numbers.ts';
	import { FilterBar, Select } from '#lib/components/ui/index.ts';
	import WishlistSection from '../career/wishlist-section.svelte';
	import { matches } from '../search.ts';
	import DrugsSection from './drugs-section.svelte';
	import type { Editor } from './editor.svelte.ts';
	import ExplainedValue from '../formula/explained-value.svelte';
	import { priced } from '../formula/formula.svelte.ts';
	import ItemListSection from './item-list-section.svelte';
	import type { Row } from './item-rows.ts';
	import LifestylePoints from './lifestyle-points.svelte';

	interface Section {
		kind: ListKind;
		title: string;
		addLabel: string;
		child?: { kind: ListKind; label: string };
		/** The grade new ware starts at. */
		grade?: string;
		rows: Row[];
	}
	let { editor }: { editor: Editor } = $props();
	const doc = $derived(editor.doc);
	const sheet = $derived(editor.sheet);
	// Prototype transhuman ware costs no essence, up to the quality's limit.
	const prototypeToggle = (w: { prototypeTranshuman: boolean }) =>
		sheet.prototypeTranshuman
			? {
					label: 'Prototype',
					on: w.prototypeTranshuman,
					set: (on: boolean) => ({ prototypeTranshuman: on })
				}
			: undefined;
	let grade = $state('Standard');
	const GRADES = $derived(
		editor.wareGrades.cyberware.length ? editor.wareGrades.cyberware : ['Standard']
	);
	const bioGrade = $derived(editor.wareGrades.bioware.includes(grade) ? grade : 'Standard');

	const essence = (id: string) => {
		const w = sheet.cyberware.find((w) => w.id === id);
		return { label: 'Essence', value: w?.essence ?? 0, formulas: w?.formula ? [w.formula] : [] };
	};
	/** What an item cost, with what is fitted to it. Nothing for what came free with something else. */
	const price = (id: string) => {
		const n = editor.build?.prices[id];
		return !n ? undefined : nuyen(n);
	};

	const sections = $derived<Section[]>([
		{
			kind: 'weapon',
			title: 'Weapons',
			addLabel: 'Add weapon',
			child: { kind: 'accessory', label: 'Accessory' },
			rows: sheet.weapons
				.filter((w) => !w.natural)
				.map((w) => ({
					id: w.id,
					name: w.name,
					detail: `Pool ${w.pool} · DV ${w.damage} · AP ${w.ap}`,
					cost: price(w.id),
					children: doc.weapons
						.find((x) => x.id === w.id)
						?.accessories.filter((a) => !a.includedInParent)
						.map((a) => ({
							id: a.id,
							name: a.name,
							detail: a.mount === 'None' ? undefined : a.mount,
							cost: price(a.id)
						}))
				}))
		},
		{
			kind: 'armor',
			title: 'Armor',
			addLabel: 'Add armor',
			child: { kind: 'armorMod', label: 'Mod' },
			rows: sheet.armor.map((a) => ({
				id: a.id,
				name: a.name,
				cost: price(a.id),
				detail:
					a.capacityLeft === undefined
						? `Armor ${a.rating}`
						: `Armor ${a.rating} · capacity left ${a.capacityLeft}`,
				children: doc.armor
					.find((x) => x.id === a.id)
					?.mods.filter((m) => !m.includedInParent)
					.map((m) => ({
						id: m.id,
						name: m.name,
						cost: price(m.id),
						detail: m.rating ? `Rating ${m.rating}` : undefined
					}))
			}))
		},
		{
			kind: 'cyberware',
			title: 'Cyberware',
			addLabel: 'Add cyberware',
			child: { kind: 'cyberware', label: 'Part' },
			grade: GRADES.includes(grade) ? grade : GRADES[0],
			rows: doc.cyberware
				.filter((w) => w.kind === 'Cyberware')
				.map((w) => ({
					id: w.id,
					name: w.name,
					cost: price(w.id),
					detail: [w.location, w.grade, `${essence(w.id).value} essence`]
						.filter(Boolean)
						.join(' · '),
					explain: essence(w.id),
					rating: w.rating || undefined,
					maxRating: w.rating ? 6 : undefined,
					toggle: prototypeToggle(w),
					children: w.children
						.filter((c) => !c.includedInParent)
						.map((c) => ({
							id: c.id,
							name: c.name,
							cost: price(c.id),
							detail: c.rating ? `Rating ${c.rating}` : undefined
						}))
				}))
		},
		{
			kind: 'bioware',
			title: 'Bioware',
			addLabel: 'Add bioware',
			grade: bioGrade,
			rows: doc.cyberware
				.filter((w) => w.kind === 'Bioware')
				.map((w) => ({
					id: w.id,
					name: w.name,
					cost: price(w.id),
					detail: `${w.grade} · ${essence(w.id).value} essence`,
					explain: essence(w.id),
					rating: w.rating || undefined,
					maxRating: w.rating ? 6 : undefined,
					toggle: prototypeToggle(w)
				}))
		},
		{
			kind: 'gear',
			title: 'Gear',
			addLabel: 'Add gear',
			child: { kind: 'gear', label: 'Item' },
			rows: doc.gear.map((g) => ({
				id: g.id,
				name: g.extra ? `${g.name} (${g.extra})` : g.name,
				cost: price(g.id),
				rating: g.rating || undefined,
				maxRating: g.rating ? 12 : undefined,
				qty: g.qty,
				children: g.children
					.filter((c) => !c.includedInParent)
					.map((c) => ({
						id: c.id,
						name: c.name,
						cost: price(c.id),
						detail:
							[c.rating && `Rating ${c.rating}`, c.qty > 1 && `Quantity ${c.qty}`]
								.filter(Boolean)
								.join(' · ') || undefined
					}))
			}))
		},
		{
			kind: 'vehicle',
			title: 'Vehicles and drones',
			addLabel: 'Add vehicle',
			child: { kind: 'vehicleMod', label: 'Mod' },
			rows: doc.vehicles.map((v) => ({
				id: v.id,
				name: v.name,
				cost: price(v.id),
				children: v.mods
					.filter((m) => !m.includedInParent)
					.map((m) => ({ id: m.id, name: m.name, cost: price(m.id) }))
			}))
		},
		{
			kind: 'lifestyle',
			title: 'Lifestyles',
			addLabel: 'Add lifestyle',
			child: { kind: 'lifestyleQuality', label: 'Quality' },
			rows: sheet.lifestyles.map((l) => ({
				id: l.id,
				name: l.name,
				detail: `${nuyen(l.cost)} a ${l.increment}`,
				explain: {
					label: `Cost of a ${l.increment}`,
					value: nuyen(l.cost),
					formulas: priced(l.formula)
				},
				children: (doc.lifestyles.find((d) => d.id === l.id)?.qualities ?? []).map((q) => ({
					id: q.id,
					name: q.extra ? `${q.name} (${q.extra})` : q.name
				}))
			}))
		}
	]);

	let query = $state('');
	let picked = $state('all');
	const chips = $derived([
		{ id: 'all', label: 'All' },
		{ id: 'wishlist', label: 'Wishlist', count: doc.wishlist.length || undefined },
		...[
			...sections.map((s) => ({ id: s.kind, label: s.title, count: s.rows.length })),
			{ id: 'drug', label: 'Drugs', count: sheet.drugs.length }
		].filter((c) => c.count)
	]);
	// Removing the last item of a section takes its chip away: fall back to everything.
	const section = $derived(chips.some((c) => c.id === picked) ? picked : 'all');
	const searching = $derived(query.trim() !== '');
	const inside = (r: Row) => (r.children ?? []).some((c) => matches(query, c.name));
	// A search looks through everything, whichever section is picked.
	const shown = $derived(
		searching
			? sections
					.map((s) => ({
						...s,
						rows: s.rows.filter((r) => matches(query, r.name, r.detail) || inside(r))
					}))
					.filter((s) => s.rows.length)
			: sections.filter((s) => section === 'all' || section === s.kind)
	);
	const drugs = $derived(
		searching
			? sheet.drugs.some((d) => matches(query, d.name))
			: section === 'all' || section === 'drug'
	);
</script>

<div class="space-y-6">
	<FilterBar
		bind:query
		label="Search gear"
		{chips}
		bind:value={
			() => (searching ? 'all' : section),
			(v) => {
				picked = v;
				query = '';
			}
		}
	/>
	{#if sheet.purchase.blackMarketDiscount || sheet.purchase.stolenAllowance}
		<div class="flex flex-wrap gap-4 text-sm" data-testid="purchase-options">
			{#if sheet.purchase.blackMarketDiscount}
				<label class="flex items-center gap-2">
					<input type="checkbox" bind:checked={editor.purchase.discounted} />
					Buy with the black market discount (10%)
				</label>
			{/if}
			{#if sheet.purchase.stolenAllowance}
				<label class="flex items-center gap-2">
					<input type="checkbox" bind:checked={editor.purchase.stolen} />
					Pay from stolen gear ({editor.build?.pools.stolen?.used ?? 0} of
					{nuyen(sheet.purchase.stolenAllowance)} used)
				</label>
			{/if}
		</div>
	{/if}

	{#if !searching && section === 'wishlist'}<WishlistSection {editor} />{/if}
	{#each shown as s (s.kind)}
		{#if s.kind === 'cyberware' || (s.kind === 'bioware' && section === 'bioware')}
			<div class="flex items-center gap-2 text-sm">
				<p class="mr-auto text-muted-foreground">
					Essence
					<ExplainedValue
						title="Essence"
						value={Number(sheet.essence.toFixed(2))}
						formulas={sheet.formulas.essence}
					/>
				</p>
				<label for="grade">Grade for new ware</label>
				<Select id="grade" bind:value={grade} class="h-9">
					{#each GRADES as g (g)}<option value={g}>{g}</option>{/each}
				</Select>
			</div>
		{/if}
		<ItemListSection
			{editor}
			title={s.title}
			kind={s.kind}
			addLabel={s.addLabel}
			grade={s.grade}
			child={s.child}
			rows={s.rows}
			total={sections.find((x) => x.kind === s.kind)?.rows.length}
			opens={searching ? inside : undefined}
			fold
		/>
		{#if s.kind === 'lifestyle'}<LifestylePoints {editor} />{/if}
	{/each}
	{#if drugs}<DrugsSection {editor} />{/if}
	{#if searching && !shown.length && !drugs}
		<p class="text-sm text-muted-foreground">Nothing matches the search.</p>
	{/if}
</div>
