<!-- Career mode: spend karma and nuyen, initiate, and keep the expense log with undo. -->
<script lang="ts">
	import EffectsSection from '../build/effects-section.svelte';
	import type { ListKind } from '@chummer/engine';
	import { Alert, Button, Input, TabList } from '#lib/components/ui/index.ts';
	import { cn } from '#lib/utils.ts';
	import { Editor, type EditorState, type PickedRecord } from '../build/editor.svelte.ts';
	import PromptSheet from '../build/prompt-sheet.svelte';
	import RecordPicker from '../build/record-picker.svelte';
	import FociSection from '../build/foci-section.svelte';
	import CalendarSection from './calendar-section.svelte';
	import PowersProgramsSection from '../build/powers-programs-section.svelte';
	import InitiationSection from '../build/initiation-section.svelte';
	import SpiritsSection from '../build/spirits-section.svelte';
	import ContactsSection from '../build/contacts-section.svelte';
	import IdentitySection from '../build/identity-section.svelte';
	import HouseRulesSection from '../build/house-rules-section.svelte';
	import InventorySection from './inventory-section.svelte';
	import MatrixSection from './matrix-section.svelte';
	import VehiclesSection from './vehicles-section.svelte';
	import DrugsSection from '../build/drugs-section.svelte';
	import LifestylePoints from '../build/lifestyle-points.svelte';
	import ReputationSection from './reputation-section.svelte';

	let { initial }: { initial: EditorState } = $props();
	// svelte-ignore state_referenced_locally
	const editor = new Editor(initial);
	const doc = $derived(editor.doc);
	const sheet = $derived(editor.sheet);
	const career = $derived(editor.career);
	const costs = $derived(career?.costs);
	const awakened = $derived(doc.magEnabled || doc.resEnabled);
	const tabs = $derived([
		'Advance',
		...(awakened ? ['Magic'] : []),
		'Gear',
		'Buy',
		'Contacts',
		'Profile',
		'Effects',
		'Calendar',
		'Log'
	]);
	let tab = $state<string>('Advance');
	// Port of the purchase forms' Free, Black Market Discount and Markup options.
	let buyFree = $state(false);
	let buyDiscount = $state(false);
	let buyMarkup = $state(0);
	const nuyen = (n: number) => `${n.toLocaleString('en-US')}¥`;

	let pickSkill = $state(false);
	let newGroup = $state('');
	const newGroups = $derived(
		editor.skillGroupOptions.filter(
			(g) =>
				!sheet.skillGroups.some((x) => x.name === g.name && x.rating > 0) &&
				(costs?.skillGroups[g.name] ?? -1) >= 0
		)
	);
	let pickSpell = $state(false);
	let pickArt = $state(false);
	// A new specialization: the skill (active by name, knowledge by id) and its name.
	const specTargets = $derived([
		...sheet.skills.filter((s) => s.rating > 0).map((s) => ({ key: s.name, name: s.name })),
		...sheet.knowledgeSkills
			.filter((s) => !s.native && s.rating > 0)
			.map((s) => ({ key: s.id, name: s.name }))
	]);
	let specSkill = $state<string | undefined>(undefined);
	let specName = $state('');
	const specCost = $derived(costs?.specializations[specSkill ?? ''] ?? 0);
	let pickQuality = $state(false);
	// A picked quality whose bonus asks for a choice before it is taken.
	let askingQuality = $state<PickedRecord | null>(null);
	function takeQuality(r: PickedRecord, extra?: string) {
		void editor.send([
			{ type: 'takeQuality', name: r.name, sourceId: r.id, ...(extra ? { extra } : {}) }
		]);
	}
	// The martial art a picked technique is learned for.
	let techniqueFor = $state<{ id: string; name: string } | null>(null);
	let pickTechnique = $state(false);
	let buyKind = $state<ListKind | null>(null);
	// The weapon, armor or vehicle a bought accessory or mod is fitted to.
	let buyParent = $state<{ id: string; name: string } | null>(null);
	// A picked record whose bonus asks for a choice before it is bought.
	let asking = $state<PickedRecord | null>(null);
	function buy(r: PickedRecord, extra?: string) {
		if (!buyKind) return;
		void editor.send([
			{
				type: 'buy',
				item: {
					type: 'addItem',
					kind: buyKind,
					name: r.name,
					sourceId: r.id,
					...(extra ? { extra } : {}),
					...(buyKind === 'cyberware' || buyKind === 'bioware'
						? { grade: wareGrade(buyKind) }
						: {}),
					...(buyParent ? { parentId: buyParent.id } : {}),
					...(buyDiscount && editor.sheet.purchase.blackMarketDiscount ? { discounted: true } : {})
				},
				...(buyFree ? { free: true } : {}),
				...(buyMarkup ? { markup: buyMarkup } : {})
			}
		]);
	}
	const fittable = $derived([
		...doc.weapons.map((w) => ({
			kind: 'accessory' as const,
			label: 'accessory',
			id: w.id,
			name: w.name
		})),
		...doc.armor.map((a) => ({ kind: 'armorMod' as const, label: 'mod', id: a.id, name: a.name })),
		...doc.vehicles.map((v) => ({
			kind: 'vehicleMod' as const,
			label: 'mod',
			id: v.id,
			name: v.name
		}))
	]);
	let buyOpen = $state(false);
	// The grade of bought cyberware and bioware, from the grades the character may pick.
	let grade = $state('Standard');
	const wareGrade = (kind: 'cyberware' | 'bioware') => {
		const list = editor.wareGrades[kind];
		return list.includes(grade) ? grade : (list[0] ?? 'Standard');
	};
	let sellPercent = $state<number | string>(50);
	const sellable = $derived([
		// Unarmed attacks come with the body and cannot be sold.
		...doc.weapons
			.filter((x) => x.category !== 'Unarmed')
			.map((x) => ({ kind: 'weapon' as const, id: x.id, name: x.name })),
		...doc.armor.map((x) => ({ kind: 'armor' as const, id: x.id, name: x.name })),
		...doc.gear.map((x) => ({ kind: 'gear' as const, id: x.id, name: x.name })),
		...doc.cyberware.map((x) => ({
			kind: x.kind === 'Bioware' ? ('bioware' as const) : ('cyberware' as const),
			id: x.id,
			name: x.name
		})),
		...doc.vehicles.map((x) => ({ kind: 'vehicle' as const, id: x.id, name: x.name }))
	]);
	const BUY: { kind: ListKind; label: string }[] = [
		{ kind: 'weapon', label: 'Weapon' },
		{ kind: 'armor', label: 'Armor' },
		{ kind: 'gear', label: 'Gear' },
		{ kind: 'cyberware', label: 'Cyberware' },
		{ kind: 'bioware', label: 'Bioware' },
		{ kind: 'vehicle', label: 'Vehicle' },
		{ kind: 'lifestyle', label: 'Lifestyle' }
	];

	let initiation = $state({ group: false, ordeal: false, schooling: false });
	let amount = $state('');
	let reason = $state('');
	let kind = $state<'Karma' | 'Nuyen'>('Karma');
	const log = $derived(doc.expenses.map((e, index) => ({ ...e, index })).reverse());
	const technomancer = $derived(doc.resEnabled && !doc.magEnabled);
</script>

<div class="space-y-4" aria-busy={editor.busy}>
	{#if career}
		<div
			class="sticky top-0 z-20 -mx-4 flex gap-4 border-b bg-background/95 px-4 py-2 backdrop-blur"
			data-testid="balances"
		>
			<span>
				<span class="text-xs text-muted-foreground">Karma</span>
				<span class="font-semibold tabular-nums" data-testid="karma">{career.balances.karma}</span>
			</span>
			<span>
				<span class="text-xs text-muted-foreground">Nuyen</span>
				<span class="font-semibold tabular-nums" data-testid="nuyen">
					{nuyen(career.balances.nuyen)}
				</span>
			</span>
			<span class="self-center text-xs text-muted-foreground">
				{career.balances.karmaEarned} karma earned
			</span>
		</div>
	{/if}

	<TabList tabs={tabs.map((t) => ({ id: t, label: t }))} bind:value={tab} label="Career" />

	{#if editor.error}
		<Alert>
			<p>{editor.error}</p>
			{#if editor.conflict}
				<Button size="sm" variant="outline" class="mt-2" onclick={() => location.reload()}>
					Reload
				</Button>
			{/if}
		</Alert>
	{/if}

	<div role="tabpanel" aria-label={tab}>
		{#if tab === 'Advance' && costs}
			<div class="space-y-6">
				<section>
					<h3 class="mb-1 font-semibold">Attributes</h3>
					<ul class="divide-y">
						{#each [...sheet.attributes, ...sheet.specialAttributes] as a (a.abbrev)}
							{@const cost = costs.attributes[a.abbrev] ?? -1}
							<li class="flex items-center justify-between gap-2 py-1.5">
								<span>
									<span class="font-medium">{a.abbrev}</span>
									<span class="text-sm text-muted-foreground">{a.value} of {a.totalMaximum}</span>
								</span>
								<Button
									size="sm"
									variant="outline"
									type="button"
									aria-label="Raise {a.abbrev}: {cost < 0 ? 'Max' : `+1 for ${cost}`}"
									disabled={cost < 0 || cost > (career?.balances.karma ?? 0) || editor.busy}
									onclick={() =>
										void editor.send([{ type: 'improveAttribute', abbrev: a.abbrev as never }])}
								>
									{cost < 0 ? 'Max' : `+1 for ${cost}`}
								</Button>
							</li>
						{/each}
					</ul>
				</section>
				<section data-testid="career-skill-groups">
					<h3 class="mb-1 font-semibold">Skill groups</h3>
					<ul class="divide-y">
						{#each sheet.skillGroups.filter((g) => g.rating > 0) as g (g.name)}
							{@const cost = costs.skillGroups[g.name] ?? -1}
							<li class="flex items-center justify-between gap-2 py-1.5">
								<span class="min-w-0">
									<span class="font-medium">{g.name}</span>
									<span class="text-sm text-muted-foreground">{g.rating}</span>
									<span class="block truncate text-xs text-muted-foreground">
										{g.broken ? 'Broken: raise its skills one at a time' : g.skills.join(', ')}
									</span>
								</span>
								<Button
									size="sm"
									variant="outline"
									type="button"
									aria-label="Raise {g.name} group: {g.broken
										? 'Broken'
										: cost < 0
											? 'Max'
											: `+1 for ${cost}`}"
									disabled={g.broken ||
										cost < 0 ||
										cost > (career?.balances.karma ?? 0) ||
										editor.busy}
									onclick={() => void editor.send([{ type: 'improveSkillGroup', name: g.name }])}
								>
									{g.broken ? 'Broken' : cost < 0 ? 'Max' : `+1 for ${cost}`}
								</Button>
							</li>
						{:else}
							<li class="py-1.5 text-sm text-muted-foreground">No skill groups yet.</li>
						{/each}
					</ul>
					{#if newGroups.length}
						<form
							class="mt-2 flex flex-wrap items-end gap-2"
							aria-label="Learn a skill group"
							onsubmit={(e) => {
								e.preventDefault();
								if (!newGroup) return;
								void editor.send([{ type: 'improveSkillGroup', name: newGroup }]);
								newGroup = '';
							}}
						>
							<select
								bind:value={newGroup}
								aria-label="New skill group"
								class="h-9 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm"
							>
								<option value="">Choose a group</option>
								{#each newGroups as g (g.name)}
									<option value={g.name}>
										{g.name} ({costs.skillGroups[g.name]} karma)
									</option>
								{/each}
							</select>
							<Button
								size="sm"
								type="submit"
								disabled={!newGroup ||
									(costs.skillGroups[newGroup] ?? 0) > (career?.balances.karma ?? 0) ||
									editor.busy}
							>
								Learn group
							</Button>
						</form>
					{/if}
				</section>
				<section>
					<div class="mb-1 flex items-center justify-between">
						<h3 class="font-semibold">Skills</h3>
						<Button size="sm" variant="outline" type="button" onclick={() => (pickSkill = true)}>
							Learn skill
						</Button>
					</div>
					<ul class="divide-y">
						{#each sheet.skills.filter((s) => s.rating > 0) as s (s.id)}
							{@const cost = costs.skills[s.name] ?? -1}
							<li class="flex items-center justify-between gap-2 py-1.5">
								<span>
									<span class="font-medium">{s.name}</span>
									<span class="text-sm text-muted-foreground">{s.rating}</span>
								</span>
								<Button
									size="sm"
									variant="outline"
									type="button"
									aria-label="Raise {s.name}: {cost < 0 ? 'Max' : `+1 for ${cost}`}"
									disabled={cost < 0 || cost > (career?.balances.karma ?? 0) || editor.busy}
									onclick={() => void editor.send([{ type: 'improveSkill', name: s.name }])}
								>
									{cost < 0 ? 'Max' : `+1 for ${cost}`}
								</Button>
							</li>
						{/each}
						{#each sheet.knowledgeSkills as s (s.id)}
							{@const cost = costs.knowledgeSkills[s.id] ?? -1}
							<li class="flex items-center justify-between gap-2 py-1.5">
								<span>
									<span class="font-medium">{s.name}</span>
									<span class="text-sm text-muted-foreground">
										{s.native ? 'Native' : s.rating}
									</span>
								</span>
								{#if !s.native}
									<Button
										size="sm"
										variant="outline"
										type="button"
										aria-label="Raise {s.name}: {cost < 0 ? 'Max' : `+1 for ${cost}`}"
										disabled={cost < 0 || cost > (career?.balances.karma ?? 0) || editor.busy}
										onclick={() => void editor.send([{ type: 'improveKnowledgeSkill', id: s.id }])}
									>
										{cost < 0 ? 'Max' : `+1 for ${cost}`}
									</Button>
								{/if}
							</li>
						{/each}
					</ul>
					<form
						class="flex flex-wrap items-end gap-2"
						aria-label="Learn a specialization"
						onsubmit={(e) => {
							e.preventDefault();
							if (!specSkill || !specName.trim()) return;
							void editor.send([
								{ type: 'learnSpecialization', skill: specSkill, name: specName.trim() }
							]);
							specName = '';
						}}
					>
						<label class="flex min-w-0 flex-1 flex-col gap-1 text-sm">
							Specialize
							<select
								class="h-9 rounded-md border bg-background px-2"
								bind:value={specSkill}
								aria-label="Skill to specialize"
							>
								{#each specTargets as t (t.key)}
									<option value={t.key}>{t.name}</option>
								{/each}
							</select>
						</label>
						<Input
							class="min-w-0 flex-1"
							bind:value={specName}
							placeholder="Specialization"
							aria-label="Specialization"
							list="spec-options-career"
						/>
						<datalist id="spec-options-career">
							{#each editor.sheet.skills.find((k) => k.name === specSkill)?.suggestedSpecializations ?? [] as o (o)}
								<option value={o}></option>
							{/each}
						</datalist>
						<Button
							size="sm"
							type="submit"
							disabled={!specSkill ||
								!specName.trim() ||
								specCost > (career?.balances.karma ?? 0) ||
								editor.busy}
						>
							Learn for {specCost}
						</Button>
					</form>
				</section>
				<section class="space-y-2">
					<div class="flex items-center justify-between">
						<h3 class="font-semibold">Martial arts</h3>
						<Button size="sm" variant="outline" type="button" onclick={() => (pickArt = true)}>
							Learn martial art
						</Button>
					</div>
					<ul class="divide-y text-sm" data-testid="martial-arts">
						{#each doc.martialArts as m (m.id)}
							<li class="py-1.5">
								<div class="flex items-center justify-between gap-2">
									<span class="min-w-0 flex-1 font-medium">{m.name}</span>
									<Button
										size="sm"
										variant="outline"
										type="button"
										aria-label="Learn technique for {m.name}"
										disabled={editor.busy}
										onclick={() => {
											techniqueFor = { id: m.id, name: m.name };
											pickTechnique = true;
										}}
									>
										+ technique{m.techniques.length ? ` (${costs.technique})` : ''}
									</Button>
								</div>
								{#if m.techniques.length}
									<ul class="mt-1 pl-4 text-muted-foreground" aria-label="Techniques of {m.name}">
										{#each m.techniques as t (t.id)}<li>{t.name}</li>{/each}
									</ul>
								{/if}
							</li>
						{:else}
							<li class="py-1.5 text-muted-foreground">None yet.</li>
						{/each}
					</ul>
				</section>
				<section class="space-y-2">
					<div class="flex items-center justify-between">
						<h3 class="font-semibold">Qualities</h3>
						<Button size="sm" variant="outline" type="button" onclick={() => (pickQuality = true)}>
							Take quality
						</Button>
					</div>
					<p class="text-xs text-muted-foreground">
						Positive qualities cost twice their karma in play; negative ones give none.
					</p>
					<ul class="divide-y text-sm" data-testid="career-qualities">
						{#each doc.qualities as q (q.id)}
							{@const label = q.extra ? `${q.name} (${q.extra})` : q.name}
							{@const fixed = q.origin === 'Metatype' || q.origin === 'Improvement'}
							<li class="flex items-center justify-between gap-2 py-1.5">
								<span class="min-w-0 flex-1">
									{label}
									<span class="text-xs text-muted-foreground">{q.type.toLowerCase()}</span>
								</span>
								{#if !fixed && q.type === 'Negative'}
									{@const cost = costs.buyOff[q.id] ?? 0}
									<Button
										size="sm"
										variant="outline"
										type="button"
										aria-label="Buy off {label} for {cost}"
										disabled={cost > (career?.balances.karma ?? 0) || editor.busy}
										onclick={() => void editor.send([{ type: 'removeQuality', id: q.id }])}
									>
										Buy off ({cost})
									</Button>
								{:else if !fixed && q.type === 'Positive'}
									<Button
										size="sm"
										variant="ghost"
										type="button"
										aria-label="Remove {label}"
										disabled={editor.busy}
										onclick={() => void editor.send([{ type: 'removeQuality', id: q.id }])}
									>
										Remove
									</Button>
								{/if}
							</li>
						{:else}
							<li class="py-1.5 text-muted-foreground">None yet.</li>
						{/each}
					</ul>
				</section>
				<PowersProgramsSection {editor} />
			</div>
		{:else if tab === 'Magic' && costs}
			<div class="space-y-6">
				<section class="space-y-2">
					<h3 class="font-semibold">{technomancer ? 'Submersion' : 'Initiation'}</h3>
					<p class="text-sm" data-testid="grade">
						Grade {doc.initiationGrades.length}
					</p>
					<div class="flex flex-wrap gap-4 text-sm">
						<label class="flex items-center gap-2">
							<input type="checkbox" bind:checked={initiation.group} /> Group
						</label>
						<label class="flex items-center gap-2">
							<input type="checkbox" bind:checked={initiation.ordeal} /> Ordeal
						</label>
						<label class="flex items-center gap-2">
							<input type="checkbox" bind:checked={initiation.schooling} /> Schooling
						</label>
					</div>
					<Button
						type="button"
						disabled={editor.busy}
						onclick={() => void editor.send([{ type: 'initiate', ...initiation }])}
					>
						{technomancer ? 'Submerge' : 'Initiate'} (about {costs.initiation} karma before discounts)
					</Button>
				</section>
				{#if doc.magician || doc.technomancer}
					<section class="space-y-2">
						<div class="flex items-center justify-between">
							<h3 class="font-semibold">{doc.magician ? 'Spells' : 'Complex forms'}</h3>
							<Button size="sm" variant="outline" type="button" onclick={() => (pickSpell = true)}>
								{doc.magician
									? `Learn spell (${costs.spell})`
									: `Learn form (${costs.complexForm})`}
							</Button>
						</div>
						<ul class="divide-y text-sm" data-testid="known-spells">
							{#each doc.magician ? doc.spells : doc.complexForms as s (s.id)}
								<li class="py-1.5">{s.name}</li>
							{/each}
						</ul>
					</section>
				{/if}
				{#if doc.adept && doc.magician}
					<section class="flex items-center justify-between gap-2" data-testid="power-points">
						<span class="text-sm">
							<span class="font-semibold">Power points bought:</span>
							{doc.magSplitAdept}
						</span>
						<Button
							size="sm"
							variant="outline"
							type="button"
							disabled={costs.powerPoint > (career?.balances.karma ?? 0) || editor.busy}
							onclick={() => void editor.send([{ type: 'buyPowerPoint' }])}
						>
							+1 for {costs.powerPoint}
						</Button>
					</section>
				{/if}
				<InitiationSection {editor} manageGrades={false} />
				{#if doc.magician || doc.technomancer}<SpiritsSection {editor} />{/if}
				{#if doc.magEnabled}<FociSection {editor} />{/if}
			</div>
		{:else if tab === 'Buy'}
			<div class="mb-3 flex flex-wrap items-center gap-4 text-sm" data-testid="purchase-options">
				<label class="flex items-center gap-2">
					<input type="checkbox" bind:checked={buyFree} />
					Free
				</label>
				{#if editor.sheet.purchase.blackMarketDiscount}
					<label class="flex items-center gap-2">
						<input type="checkbox" bind:checked={buyDiscount} />
						Black market discount (10%)
					</label>
				{/if}
				<label class="flex items-center gap-2">
					Markup %
					<input
						type="number"
						min="-99"
						max="9999"
						step="1"
						class="h-9 w-20 rounded-md border bg-background px-2"
						bind:value={buyMarkup}
					/>
				</label>
			</div>
			<div class="mb-3 flex items-center justify-end gap-2 text-sm">
				<label for="career-grade">Grade for bought ware</label>
				<select
					id="career-grade"
					bind:value={grade}
					class="h-9 rounded-md border bg-background px-2"
				>
					{#each editor.wareGrades.cyberware.length ? editor.wareGrades.cyberware : ['Standard'] as g (g)}
						<option value={g}>{g}</option>
					{/each}
				</select>
			</div>
			<div class="grid grid-cols-2 gap-2">
				{#each BUY as b (b.kind)}
					<Button
						variant="outline"
						type="button"
						onclick={() => {
							buyKind = b.kind;
							buyParent = null;
							buyOpen = true;
						}}
					>
						Buy {b.label.toLowerCase()}
					</Button>
				{/each}
			</div>
			{#if sheet.lifestyles.length}
				<section class="mt-6 space-y-2">
					<h3 class="font-semibold">Lifestyles</h3>
					<ul class="divide-y text-sm" data-testid="career-lifestyles">
						{#each sheet.lifestyles as l (l.id)}
							<li class="flex items-center justify-between gap-2 py-1.5">
								<span class="min-w-0 flex-1">
									{l.name}
									<span class="text-xs text-muted-foreground">
										{l.months}
										{l.months === 1 ? 'month' : 'months'}, {nuyen(l.cost)} a month
									</span>
								</span>
								<Button
									size="sm"
									variant="outline"
									type="button"
									aria-label="Pay a month of {l.name}"
									disabled={l.cost > (career?.balances.nuyen ?? 0) || editor.busy}
									onclick={() => void editor.send([{ type: 'payLifestyle', id: l.id }])}
								>
									+1 month
								</Button>
							</li>
						{/each}
					</ul>
				</section>
			{/if}
			{#if fittable.length}
				<section class="mt-6 space-y-2">
					<h3 class="font-semibold">Accessories and mods</h3>
					<ul class="divide-y text-sm">
						{#each fittable as f (f.id)}
							<li class="flex items-center justify-between gap-2 py-1.5">
								<span class="min-w-0 flex-1">{f.name}</span>
								<Button
									size="sm"
									variant="outline"
									type="button"
									aria-label="Buy {f.label} for {f.name}"
									onclick={() => {
										buyKind = f.kind;
										buyParent = { id: f.id, name: f.name };
										buyOpen = true;
									}}
								>
									+ {f.label}
								</Button>
							</li>
						{/each}
					</ul>
				</section>
			{/if}
			<section class="mt-6 space-y-2">
				<div class="flex items-center justify-between gap-2">
					<h3 class="font-semibold">Sell</h3>
					<label class="flex items-center gap-2 text-sm">
						For
						<Input
							class="h-8 w-20"
							type="number"
							min="0"
							step="1"
							bind:value={sellPercent}
							aria-label="Sell for percent"
						/>
						%
					</label>
				</div>
				<ul class="divide-y text-sm" data-testid="sellable">
					{#each sellable as it (it.id)}
						<li class="flex items-center justify-between gap-2 py-1.5">
							<span class="min-w-0 flex-1">{it.name}</span>
							<Button
								size="sm"
								variant="ghost"
								type="button"
								aria-label="Sell {it.name}"
								disabled={editor.busy}
								onclick={() =>
									void editor.send([
										{ type: 'sell', kind: it.kind, id: it.id, percent: Number(sellPercent) || 0 }
									])}
							>
								Sell
							</Button>
						</li>
					{:else}
						<li class="py-1.5 text-muted-foreground">Nothing to sell.</li>
					{/each}
				</ul>
			</section>
		{:else if tab === 'Gear'}
			<div class="space-y-6">
				<MatrixSection {editor} />
				<VehiclesSection {editor} />
				<LifestylePoints {editor} />
				<DrugsSection {editor} />
				<InventorySection {editor} />
			</div>
		{:else if tab === 'Contacts'}
			<ContactsSection {editor} />
		{:else if tab === 'Effects'}
			<EffectsSection {editor} />
		{:else if tab === 'Calendar'}
			<CalendarSection {editor} />
		{:else if tab === 'Profile'}
			<div class="space-y-6">
				<ReputationSection {editor} />
				<IdentitySection {editor} />
				<HouseRulesSection {editor} />
			</div>
		{:else if tab === 'Log'}
			<div class="space-y-4">
				<form
					class="flex flex-wrap items-end gap-2"
					onsubmit={(e) => {
						e.preventDefault();
						void editor
							.send([{ type: 'addExpense', kind, amount: Number(amount), reason }])
							.then((ok) => {
								if (ok) amount = reason = '';
							});
					}}
				>
					<select
						bind:value={kind}
						aria-label="Kind"
						class="h-10 rounded-md border bg-background px-2"
					>
						<option value="Karma">Karma</option>
						<option value="Nuyen">Nuyen</option>
					</select>
					<Input
						bind:value={amount}
						inputmode="decimal"
						placeholder="Amount, e.g. 5 or -200"
						aria-label="Amount"
						class="w-32"
					/>
					<Input
						bind:value={reason}
						placeholder="Reason"
						aria-label="Reason"
						class="min-w-32 flex-1"
					/>
					<Button type="submit" disabled={editor.busy}>Add</Button>
				</form>
				<ul class="divide-y" data-testid="expense-log">
					{#each log as e (e.index)}
						<li class="flex items-center justify-between gap-2 py-1.5 text-sm">
							<span class="min-w-0 flex-1">
								<span class="block">{e.reason || (e.amount > 0 ? 'Gain' : 'Spend')}</span>
								<span class="block text-xs text-muted-foreground">{e.date.slice(0, 10)}</span>
							</span>
							<span class={cn('tabular-nums', e.amount < 0 && 'text-destructive')}>
								{e.amount > 0 ? '+' : ''}{e.type === 'Nuyen'
									? nuyen(e.amount)
									: `${e.amount} karma`}
							</span>
							{#if e.undo}
								<Button
									size="sm"
									variant="ghost"
									type="button"
									aria-label="Undo {e.reason}"
									disabled={editor.busy}
									onclick={() => void editor.send([{ type: 'undoExpense', index: e.index }])}
								>
									Undo
								</Button>
							{/if}
						</li>
					{:else}
						<li class="py-2 text-sm text-muted-foreground">No entries yet.</li>
					{/each}
				</ul>
			</div>
		{/if}
	</div>
</div>

<RecordPicker
	bind:open={pickSkill}
	title="Skill"
	characterId={editor.id}
	kind="skill"
	onpick={(r: PickedRecord) => void editor.send([{ type: 'improveSkill', name: r.name }])}
/>
<RecordPicker
	bind:open={pickSpell}
	title={doc.magician ? 'Spell' : 'Complex form'}
	characterId={editor.id}
	kind={doc.magician ? 'spell' : 'complexForm'}
	onpick={(r: PickedRecord) =>
		void editor.send([
			{ type: doc.magician ? 'learnSpell' : 'learnComplexForm', name: r.name, sourceId: r.id }
		])}
/>
<RecordPicker
	bind:open={pickArt}
	title="Martial art"
	characterId={editor.id}
	kind="martialArt"
	onpick={(r: PickedRecord) =>
		void editor.send([{ type: 'learnMartialArt', name: r.name, sourceId: r.id }])}
/>
<RecordPicker
	bind:open={pickQuality}
	title="Quality"
	characterId={editor.id}
	kind="quality"
	onpick={(r: PickedRecord) => {
		const p = r.prompt;
		if (p && !(p.kind === 'choice' && p.options.length === 1)) askingQuality = r;
		else takeQuality(r);
	}}
/>
<PromptSheet
	bind:record={askingQuality}
	verb="Take"
	onanswer={(r: PickedRecord, a: string) => takeQuality(r, a)}
/>
{#if techniqueFor}
	<RecordPicker
		bind:open={pickTechnique}
		title="Technique for {techniqueFor.name}"
		characterId={editor.id}
		kind="technique"
		parentId={techniqueFor.id}
		onpick={(r: PickedRecord) =>
			void editor.send([
				{ type: 'learnMartialArt', name: r.name, sourceId: r.id, parentId: techniqueFor!.id }
			])}
	/>
{/if}
{#if buyKind}
	<RecordPicker
		bind:open={buyOpen}
		title={buyParent ? `Buy for ${buyParent.name}` : `Buy ${buyKind}`}
		characterId={editor.id}
		kind={buyKind}
		parentId={buyParent?.id}
		onpick={(r: PickedRecord) => {
			const p = r.prompt;
			if (p && !(p.kind === 'choice' && p.options.length === 1)) asking = r;
			else buy(r);
		}}
	/>
{/if}
<PromptSheet bind:record={asking} verb="Buy" onanswer={(r: PickedRecord, a: string) => buy(r, a)} />
