<!-- The character builder: sections as tabs, the points bar, and the finish step. -->
<script lang="ts">
	import { spellName } from '@chummer/engine';
	import DrugsSection from './drugs-section.svelte';
	import LifestylePoints from './lifestyle-points.svelte';
	import EffectsSection from './effects-section.svelte';
	import { onMount, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { onTabChange } from '../tab-memory.ts';
	import { tabFrom } from '../edit-links.ts';
	import { Alert, Button, Input, TabList } from '#lib/components/ui/index.ts';
	import AttributesSection from './attributes-section.svelte';
	import BasicsSection from './basics-section.svelte';
	import IdentitySection from './identity-section.svelte';
	import HouseRulesSection from './house-rules-section.svelte';
	import ContactsSection from './contacts-section.svelte';
	import { Editor, type EditorState, type PickedRecord } from './editor.svelte.ts';
	import { watchEditor } from './watch-editor.ts';
	import EditorHeader from './editor-header.svelte';
	import ChangeNotice from './change-notice.svelte';
	import ItemListSection from './item-list-section.svelte';
	import LifeModulesSection from './life-modules-section.svelte';
	import MentorSection from './mentor-section.svelte';
	import FociSection from './foci-section.svelte';
	import PowersProgramsSection from './powers-programs-section.svelte';
	import InitiationSection from './initiation-section.svelte';
	import SpiritsSection from './spirits-section.svelte';
	import LiveTotals from '../live-totals.svelte';
	import PointsBar from './points-bar.svelte';
	import RecordPicker from './record-picker.svelte';
	import SkillsSection from './skills-section.svelte';

	const PRIORITY_KEYS = ['metatype', 'attributes', 'special', 'skills', 'resources'] as const;

	let {
		initial,
		timeStamp = '',
		startTab = null,
		openedFrom = null
	}: {
		initial: EditorState;
		/** Of characterTime, for noticing changes; empty outside a campaign. */
		timeStamp?: string;
		startTab?: string | null;
		/** The sheet tab whose Edit link was followed. */
		openedFrom?: string | null;
	} = $props();
	// svelte-ignore state_referenced_locally
	let from = $state(openedFrom);
	// svelte-ignore state_referenced_locally
	const editor = new Editor(initial);
	onMount(() => watchEditor(editor, () => timeStamp));
	$effect(() => void editor.adopt(initial));
	const doc = $derived(editor.doc);
	const sheet = $derived(editor.sheet);
	// The item or life module that added a quality.
	const addedByName = (id: string) =>
		[...doc.qualities, ...flatWare(doc.cyberware)].find((x) => x.id === id)?.name ?? 'an item';
	const flatWare = (list: typeof doc.cyberware): typeof doc.cyberware =>
		list.flatMap((w) => [w, ...flatWare(w.children)]);
	// Prototype transhuman ware costs no essence, up to the quality's limit.
	const prototypeToggle = (w: { prototypeTranshuman: boolean }) =>
		sheet.prototypeTranshuman
			? {
					label: 'Prototype',
					on: w.prototypeTranshuman,
					set: (on: boolean) => ({ prototypeTranshuman: on })
				}
			: undefined;
	const magic = $derived(doc.magEnabled || doc.resEnabled);
	const tabs = $derived([
		'Basics',
		...(doc.buildMethod === 'LifeModule' ? ['Life modules'] : []),
		'Attributes',
		'Skills',
		'Qualities',
		...(magic ? [doc.resEnabled ? 'Resonance' : 'Magic'] : []),
		'Gear',
		'Contacts',
		'Effects',
		'Finish'
	]);
	// svelte-ignore state_referenced_locally
	let tab = $state<string>(tabFrom(startTab, tabs) ?? 'Basics');
	let panel = $state<HTMLElement>();
	let ignoreProblems = $state(false);
	let shownTab = untrack(() => tab);
	$effect(() => {
		if (tab === shownTab) return;
		shownTab = tab;
		from = null;
		untrack(() => {
			editor.notice = null;
			onTabChange(tab, panel);
		});
	});
	let grade = $state('Standard');
	let pickTradition = $state(false);
	const GRADES = $derived(
		editor.wareGrades.cyberware.length ? editor.wareGrades.cyberware : ['Standard']
	);
	const bioGrade = $derived(editor.wareGrades.bioware.includes(grade) ? grade : 'Standard');

	const essence = (id: string) => {
		const find = (list: typeof sheet.cyberware): number | undefined => {
			for (const w of list) {
				if (w.id === id) return w.essence;
				const c = find(w.children);
				if (c !== undefined) return c;
			}
		};
		return find(sheet.cyberware);
	};
	/** What an item cost, with what is fitted to it. Nothing for what came free with something else. */
	const price = (id: string) => {
		const n = editor.build?.prices[id];
		return !n ? undefined : `${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}¥`;
	};
	const karma = (id: string) => {
		const n = editor.build?.karmaPrices[id];
		if (!n) return undefined;
		return n < 0 ? `gives ${-n} karma` : `${n} karma`;
	};
	/** Point pools depend on the priorities, so the other steps say when they are missing. */
	const missingPriorities = $derived(
		(doc.buildMethod === 'Priority' || doc.buildMethod === 'SumtoTen') &&
			PRIORITY_KEYS.some((k) => !doc.priorities?.[k])
	);
	// Starting nuyen: Chummer asks for a roll of the lifestyle's dice when creation ends
	// (SelectLifestyleStartingNuyen). The player rolls real dice or lets the app roll.
	let lifestyleId = $state('');
	let roll = $state<number | null>(null);
	const nuyenOptions = $derived(editor.startingNuyen ?? []);
	const nuyenRoll = $derived(
		nuyenOptions.find((o) => o.lifestyleId === lifestyleId) ?? nuyenOptions[0]
	);
	const needsRoll = $derived(!!nuyenRoll && nuyenRoll.dice > 0 && nuyenRoll.multiplier > 0);
	const rollOk = $derived(
		!needsRoll ||
			(typeof roll === 'number' &&
				Number.isInteger(roll) &&
				roll >= nuyenRoll.dice &&
				roll <= nuyenRoll.dice * 6)
	);
	function rollDice() {
		if (!nuyenRoll) return;
		let total = 0;
		for (let i = 0; i < nuyenRoll.dice; i++) total += 1 + Math.floor(Math.random() * 6);
		roll = total;
	}
	async function finish() {
		const options = {
			lifestyleId: nuyenRoll?.lifestyleId || undefined,
			roll: needsRoll ? Number(roll) : 0,
			ignoreProblems
		};
		if (await editor.send([], options)) await goto(`/characters/${editor.id}`);
	}
</script>

<div class="flex flex-col gap-4" aria-busy={editor.busy}>
	<EditorHeader {editor} fallback="New runner" {tab} {from} />
	<!-- The points and, from tablets up, the tabs and errors stay in view on long pages. A phone
		has no room for all of them, so there `contents` leaves only the points bar sticky. -->
	<div
		class="contents md:sticky md:top-[3.625rem] md:z-20 md:-mx-4 md:block md:space-y-2 md:border-b md:bg-background/95 md:px-4 md:py-2 md:backdrop-blur"
	>
		{#if editor.build}<PointsBar
				build={editor.build}
				{tabs}
				onopen={(t: string) => (tab = t)}
			/>{/if}

		<TabList tabs={tabs.map((t) => ({ id: t, label: t }))} bind:value={tab} label="Build steps" />

		{#if editor.error}
			<Alert>
				<p>{editor.error}</p>
				{#if editor.problems.length}
					<ul class="mt-1 list-disc pl-5">
						{#each editor.problems as p, i (i)}<li>{p}</li>{/each}
					</ul>
				{/if}
				{#if editor.conflict}
					<Button size="sm" variant="outline" class="mt-2" onclick={() => location.reload()}>
						Reload
					</Button>
				{/if}
			</Alert>
		{/if}
	</div>

	<div class="xl:grid xl:grid-cols-[minmax(0,1fr)_18rem] xl:items-start xl:gap-x-8">
		<div role="tabpanel" aria-label={tab} bind:this={panel} class="min-w-0 scroll-mt-48">
			{#if missingPriorities && tab !== 'Basics' && tab !== 'Finish'}
				<p class="mb-4 rounded-md border bg-muted/60 p-3 text-sm" data-testid="priorities-first">
					<button
						type="button"
						class="font-medium underline underline-offset-4"
						onclick={() => (tab = 'Basics')}
					>
						Pick your priorities first
					</button>
					to know how many points and how much money there is to spend.
				</p>
			{/if}
			{#if tab === 'Basics'}
				<div class="space-y-6">
					<BasicsSection {editor} />
					<IdentitySection {editor} names={false} />
					<HouseRulesSection {editor} />
				</div>
			{:else if tab === 'Life modules'}
				<LifeModulesSection {editor} />
			{:else if tab === 'Attributes'}
				<AttributesSection {editor} />
			{:else if tab === 'Skills'}
				<SkillsSection {editor} />
			{:else if tab === 'Qualities'}
				<div class="space-y-6">
					<ItemListSection
						{editor}
						title="Qualities"
						kind="quality"
						addLabel="Add quality"
						rows={doc.qualities
							.filter((q) => q.type !== 'LifeModule')
							.map((q) => ({
								id: q.id,
								name: q.extra ? `${q.name} (${q.extra})` : q.name,
								detail: q.addedBy ? `${q.type} · from ${addedByName(q.addedBy)}` : q.type,
								cost: karma(q.id),
								fixed: !!q.addedBy
							}))}
					/>
					<ItemListSection
						{editor}
						title="Martial arts"
						kind="martialArt"
						addLabel="Add martial art"
						child={{ kind: 'technique', label: 'Technique' }}
						rows={doc.martialArts.map((m) => ({
							id: m.id,
							name: m.name,
							cost: karma(m.id),
							children: m.techniques.map((t) => ({ id: t.id, name: t.name }))
						}))}
					/>
					<PowersProgramsSection {editor} />
				</div>
			{:else if tab === 'Magic' || tab === 'Resonance'}
				<div class="space-y-6">
					{#if doc.magEnabled}
						<div class="flex items-center gap-2">
							<span class="flex-1 text-sm">
								<span class="font-medium">Tradition:</span>
								<span data-testid="tradition">{doc.tradition?.name ?? 'None'}</span>
							</span>
							<Button variant="outline" type="button" onclick={() => (pickTradition = true)}>
								Choose tradition
							</Button>
						</div>
						<RecordPicker
							bind:open={pickTradition}
							title="Tradition"
							characterId={editor.id}
							kind="tradition"
							onpick={(r: PickedRecord) =>
								void editor.send([{ type: 'setTradition', name: r.name }])}
						/>
					{/if}
					<MentorSection {editor} paragon={doc.resEnabled && !doc.magEnabled} />
					{#if doc.magician || (doc.resEnabled && !doc.magEnabled)}<SpiritsSection {editor} />{/if}
					{#if doc.magEnabled}<FociSection {editor} />{/if}
					{#if doc.magEnabled || doc.resEnabled}<InitiationSection {editor} />{/if}
					{#if doc.resEnabled}
						<ItemListSection
							{editor}
							title="Complex forms"
							kind="complexForm"
							addLabel="Add complex form"
							rows={doc.complexForms.map((c) => ({ id: c.id, name: c.name }))}
						/>
					{/if}
					{#if doc.magician}
						<ItemListSection
							{editor}
							title="Spells"
							kind="spell"
							addLabel="Add spell"
							rows={doc.spells.map((s) => ({ id: s.id, name: spellName(s), detail: s.category }))}
						/>
					{/if}
					{#if doc.adept && doc.magician}
						<div class="flex items-center gap-2 text-sm" data-testid="power-points">
							<span class="flex-1">
								<span class="font-medium">Power points bought:</span>
								{doc.magSplitAdept}
							</span>
							<Button
								size="sm"
								variant="outline"
								type="button"
								aria-label="Fewer power points"
								disabled={doc.magSplitAdept <= 0 || editor.busy}
								onclick={() =>
									void editor.send([{ type: 'setPowerPoints', value: doc.magSplitAdept - 1 }])}
							>
								−
							</Button>
							<Button
								size="sm"
								variant="outline"
								type="button"
								aria-label="More power points"
								disabled={editor.busy}
								onclick={() =>
									void editor.send([{ type: 'setPowerPoints', value: doc.magSplitAdept + 1 }])}
							>
								+
							</Button>
						</div>
					{/if}
					{#if doc.adept}
						<ItemListSection
							{editor}
							title="Adept powers"
							kind="power"
							addLabel="Add power"
							rows={doc.powers.map((p) => ({
								id: p.id,
								name: p.name,
								detail: `${sheet.magic?.powers.find((x) => x.id === p.id)?.points ?? 0} PP`
							}))}
						/>
					{/if}
					{#if sheet.magic}
						<p class="text-sm text-muted-foreground">
							Drain or fading resistance: {sheet.magic.drainPool ?? '—'}
						</p>
					{/if}
				</div>
			{:else if tab === 'Gear'}
				<div class="space-y-6">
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
									{sheet.purchase.stolenAllowance}¥ used)
								</label>
							{/if}
						</div>
					{/if}
					<ItemListSection
						{editor}
						title="Weapons"
						kind="weapon"
						addLabel="Add weapon"
						child={{ kind: 'accessory', label: 'Accessory' }}
						rows={sheet.weapons.map((w) => ({
							id: w.id,
							name: w.name,
							detail: `DV ${w.damage} · AP ${w.ap} · pool ${w.pool}`,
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
						}))}
					/>
					<ItemListSection
						{editor}
						title="Armor"
						kind="armor"
						addLabel="Add armor"
						child={{ kind: 'armorMod', label: 'Mod' }}
						rows={sheet.armor.map((a) => ({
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
						}))}
					/>
					<div class="flex items-center justify-end gap-2 text-sm">
						<label for="grade">Grade for new ware</label>
						<select id="grade" bind:value={grade} class="h-9 rounded-md border bg-background px-2">
							{#each GRADES as g (g)}<option value={g}>{g}</option>{/each}
						</select>
					</div>
					<ItemListSection
						{editor}
						title="Cyberware"
						kind="cyberware"
						addLabel="Add cyberware"
						grade={GRADES.includes(grade) ? grade : GRADES[0]}
						child={{ kind: 'cyberware', label: 'Part' }}
						rows={doc.cyberware
							.filter((w) => w.kind === 'Cyberware')
							.map((w) => ({
								id: w.id,
								name: w.name,
								cost: price(w.id),
								detail: [w.location, w.grade, `${essence(w.id) ?? 0} essence`]
									.filter(Boolean)
									.join(' · '),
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
							}))}
					/>
					<ItemListSection
						{editor}
						title="Bioware"
						kind="bioware"
						addLabel="Add bioware"
						grade={bioGrade}
						rows={doc.cyberware
							.filter((w) => w.kind === 'Bioware')
							.map((w) => ({
								id: w.id,
								name: w.name,
								cost: price(w.id),
								detail: `${w.grade} · ${essence(w.id) ?? 0} essence`,
								rating: w.rating || undefined,
								maxRating: w.rating ? 6 : undefined,
								toggle: prototypeToggle(w)
							}))}
					/>
					<ItemListSection
						{editor}
						title="Gear"
						kind="gear"
						addLabel="Add gear"
						child={{ kind: 'gear', label: 'Item' }}
						rows={doc.gear.map((g) => ({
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
						}))}
					/>
					<ItemListSection
						{editor}
						title="Vehicles and drones"
						kind="vehicle"
						addLabel="Add vehicle"
						child={{ kind: 'vehicleMod', label: 'Mod' }}
						rows={doc.vehicles.map((v) => ({
							id: v.id,
							name: v.name,
							cost: price(v.id),
							children: v.mods
								.filter((m) => !m.includedInParent)
								.map((m) => ({ id: m.id, name: m.name, cost: price(m.id) }))
						}))}
					/>
					<ItemListSection
						{editor}
						title="Lifestyles"
						kind="lifestyle"
						addLabel="Add lifestyle"
						child={{ kind: 'lifestyleQuality', label: 'Quality' }}
						rows={sheet.lifestyles.map((l) => ({
							id: l.id,
							name: l.name,
							detail: `${l.cost.toLocaleString('en-US', { maximumFractionDigits: 2 })}¥ a ${l.increment}`,
							children: (doc.lifestyles.find((d) => d.id === l.id)?.qualities ?? []).map((q) => ({
								id: q.id,
								name: q.extra ? `${q.name} (${q.extra})` : q.name
							}))
						}))}
					/>
					<LifestylePoints {editor} />
					<DrugsSection {editor} />
					<p class="text-sm text-muted-foreground">Essence {Number(sheet.essence.toFixed(2))}</p>
				</div>
			{:else if tab === 'Contacts'}
				<ContactsSection {editor} />
			{:else if tab === 'Effects'}
				<EffectsSection {editor} />
			{:else}
				<div class="space-y-3" data-testid="finish">
					{#if editor.build?.problems.length}
						<p class="font-medium">The build check found:</p>
						<ul class="list-disc space-y-1 pl-5 text-sm" data-testid="build-problems">
							{#each editor.build.problems as p, i (i)}<li>{p}</li>{/each}
						</ul>
						<label class="flex items-start gap-2 rounded-md border p-3 text-sm">
							<input type="checkbox" class="mt-0.5" bind:checked={ignoreProblems} />
							<span>Ignore these and move to career mode anyway, for example for house rules</span>
						</label>
					{:else}
						<p>The build is legal.</p>
					{/if}
					<p class="text-sm text-muted-foreground">
						Career mode starts the karma and nuyen logs, and advancement is paid for from them. A
						character cannot go back to creation, so duplicate it first if you want to keep this
						version.
					</p>
					{#if nuyenRoll}
						<fieldset class="space-y-2 rounded-md border p-3" data-testid="starting-nuyen">
							<legend class="px-1 text-sm font-medium">Starting nuyen</legend>
							{#if nuyenOptions.length > 1}
								<label class="flex items-center justify-between gap-2 text-sm">
									<span>Lifestyle</span>
									<select
										bind:value={lifestyleId}
										class="h-10 rounded-md border bg-background px-2"
									>
										{#each nuyenOptions as o (o.lifestyleId)}
											<option value={o.lifestyleId}>{o.name}</option>
										{/each}
									</select>
								</label>
							{:else if !nuyenRoll.lifestyleId}
								<p class="text-sm text-muted-foreground">
									No lifestyle yet, so the character starts on the Street.
								</p>
							{/if}
							{#if needsRoll}
								<p class="text-sm">
									Roll {nuyenRoll.dice}D6 for {nuyenRoll.name}; each pip is worth
									{nuyenRoll.multiplier.toLocaleString('en-US')}¥. Leftover nuyen up to 5,000¥ is
									added.
								</p>
								<div class="flex items-end gap-2">
									<label class="flex-1 text-sm">
										<span>Dice result ({nuyenRoll.dice} to {nuyenRoll.dice * 6})</span>
										<Input
											type="number"
											inputmode="numeric"
											min={nuyenRoll.dice}
											max={nuyenRoll.dice * 6}
											bind:value={roll}
										/>
									</label>
									<Button type="button" variant="outline" onclick={rollDice}>Roll</Button>
								</div>
								{#if rollOk && typeof roll === 'number'}
									<p class="text-sm text-muted-foreground" data-testid="starting-nuyen-total">
										{(roll * nuyenRoll.multiplier).toLocaleString('en-US')}¥ from the roll
									</p>
								{/if}
							{:else}
								<p class="text-sm text-muted-foreground">
									{nuyenRoll.name} gives no starting nuyen roll.
								</p>
							{/if}
						</fieldset>
					{/if}
					<Button
						type="button"
						disabled={(!!editor.build?.problems.length && !ignoreProblems) ||
							editor.busy ||
							!rollOk}
						onclick={finish}
					>
						Move to career mode
					</Button>
				</div>
			{/if}
		</div>
		<LiveTotals
			{sheet}
			build={editor.build}
			onfinish={tab === 'Finish' ? undefined : () => (tab = 'Finish')}
			class="hidden xl:sticky xl:top-[11rem] xl:block xl:max-h-[calc(100dvh-11.75rem)] xl:overflow-y-auto"
		/>
	</div>
</div>

<ChangeNotice {editor} />
