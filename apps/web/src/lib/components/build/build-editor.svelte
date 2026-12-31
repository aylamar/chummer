<!-- The character builder: sections as tabs, the points bar, and the finish step. -->
<script lang="ts">
	import { nuyen } from '#lib/rules/numbers.ts';
	import { spellName, sumDice } from '@chummer/engine';
	import EffectsSection from './effects-section.svelte';
	import { onMount, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { onTabChange } from '../tab-memory.ts';
	import { tabFrom } from '../edit-links.ts';
	import { d6 } from '#lib/rules/d6.ts';
	import { Alert, Button, Input, TabList, Select } from '#lib/components/ui/index.ts';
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
	import GearSection from './gear-section.svelte';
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
	let pickTradition = $state(false);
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
	const finishReason = $derived(
		editor.build?.problems.length && !ignoreProblems
			? 'Fix what the build check found, or choose to ignore it above'
			: !rollOk
				? 'Enter or roll the starting nuyen dice first'
				: undefined
	);
	function rollDice() {
		if (nuyenRoll) roll = sumDice(nuyenRoll.dice, d6).total;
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
							<Button
								size="sm"
								variant="outline"
								type="button"
								onclick={() => (pickTradition = true)}
							>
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
								blocked={doc.magSplitAdept <= 0 && 'None are bought'}
								disabled={editor.busy}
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
							rows={(sheet.magic?.powers ?? []).map((p) => ({
								id: p.id,
								name: p.granted && p.extra ? `${p.name} (${p.extra})` : p.name,
								detail: p.granted
									? `Free${p.rating > 1 ? `, ${p.rating} levels` : ''}`
									: `${p.points} PP${p.free ? `, ${p.free} free` : ''}`,
								fixed: p.granted
							}))}
						/>
					{/if}
					{#if doc.magician || (doc.resEnabled && !doc.magEnabled)}<SpiritsSection {editor} />{/if}
					{#if doc.magEnabled}<FociSection {editor} />{/if}
					{#if doc.magEnabled || doc.resEnabled}<InitiationSection {editor} />{/if}
					{#if sheet.magic}
						<p class="text-sm text-muted-foreground">
							Drain or fading resistance: {sheet.magic.drainPool ?? '—'}
						</p>
					{/if}
				</div>
			{:else if tab === 'Gear'}
				<GearSection {editor} />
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
						Career mode starts the karma and nuyen logs, and advancement is paid for from them. To
						go back to creation later, restore an earlier version on the sheet's History tab. To
						keep both versions, duplicate the character first.
					</p>
					{#if nuyenRoll}
						<fieldset class="space-y-2 rounded-md border p-3" data-testid="starting-nuyen">
							<legend class="px-1 text-sm font-medium">Starting nuyen</legend>
							{#if nuyenOptions.length > 1}
								<label class="flex items-center justify-between gap-2 text-sm">
									<span>Lifestyle</span>
									<Select bind:value={lifestyleId}>
										{#each nuyenOptions as o (o.lifestyleId)}
											<option value={o.lifestyleId}>{o.name}</option>
										{/each}
									</Select>
								</label>
							{:else if !nuyenRoll.lifestyleId}
								<p class="text-sm text-muted-foreground">
									No lifestyle yet, so the character starts on the Street.
								</p>
							{/if}
							{#if needsRoll}
								<p class="text-sm">
									Roll {nuyenRoll.dice}D6 for {nuyenRoll.name}; each pip is worth
									{nuyen(nuyenRoll.multiplier)}. Leftover nuyen up to 5,000¥ is added.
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
										{nuyen(roll * nuyenRoll.multiplier)} from the roll
									</p>
								{/if}
							{:else}
								<p class="text-sm text-muted-foreground">
									{nuyenRoll.name} gives no starting nuyen roll.
								</p>
							{/if}
						</fieldset>
					{/if}
					<Button type="button" blocked={finishReason} disabled={editor.busy} onclick={finish}>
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
