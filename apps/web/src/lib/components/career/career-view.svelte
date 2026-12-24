<!-- Career mode: spend karma and nuyen, initiate, and keep the expense log with undo. -->
<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import LiveTotals from '../live-totals.svelte';
	import EffectsSection from '../build/effects-section.svelte';
	import type { ListKind } from '@chummer/engine';
	import { onTabChange } from '../tab-memory.ts';
	import { Alert, Button, TabList } from '#lib/components/ui/index.ts';
	import { Editor, type EditorState, type PickedRecord } from '../build/editor.svelte.ts';
	import PromptSheet from '../build/prompt-sheet.svelte';
	import RecordPicker from '../build/record-picker.svelte';
	import FociSection from '../build/foci-section.svelte';
	import ExpenseLog from './expense-log.svelte';
	import { tabFrom } from '../edit-links.ts';
	import CalendarSection from './calendar-section.svelte';
	import InitiationSection from '../build/initiation-section.svelte';
	import SpiritsSection from '../build/spirits-section.svelte';
	import ContactsSection from '../build/contacts-section.svelte';
	import IdentitySection from '../build/identity-section.svelte';
	import HouseRulesSection from '../build/house-rules-section.svelte';
	import AdvanceSection from './advance-section.svelte';
	import GearTab from './gear-tab.svelte';
	import ReputationSection from './reputation-section.svelte';

	let { initial, startTab = null }: { initial: EditorState; startTab?: string | null } = $props();
	// svelte-ignore state_referenced_locally
	const editor = new Editor(initial);
	const doc = $derived(editor.doc);
	const sheet = $derived(editor.sheet);
	const career = $derived(editor.career);
	const costs = $derived(career?.costs);
	const awakened = $derived(doc.magEnabled || doc.resEnabled);
	const tabs = $derived([
		'Advance',
		'Log',
		...(awakened ? ['Magic'] : []),
		'Gear',
		'Buy',
		'Contacts',
		'Profile',
		'Effects',
		'Calendar'
	]);
	const label = (t: string) => (t === 'Log' ? 'Karma and nuyen' : t);
	// Links open a tab by name; `karma` and `nuyen` open that log.
	const wantsLog = (t: string | null) => t === 'karma' || t === 'nuyen';
	// svelte-ignore state_referenced_locally
	let tab = $state<string>(wantsLog(startTab) ? 'Log' : (tabFrom(startTab, tabs) ?? 'Advance'));
	let panel = $state<HTMLElement>();
	let shownTab = untrack(() => tab);
	$effect(() => {
		if (tab === shownTab) return;
		shownTab = tab;
		bought = '';
		untrack(() => onTabChange(tab, panel));
	});
	async function openLog(kind: 'karma' | 'nuyen') {
		tab = 'Log';
		await tick();
		document.getElementById(`${kind}-log`)?.scrollIntoView();
	}
	// On a phone the logs are stacked, so a link to the nuyen log scrolls to it.
	onMount(() => {
		if (startTab === 'karma' || startTab === 'nuyen') void openLog(startTab);
	});
	// Port of the purchase forms' Free, Black Market Discount and Markup options.
	let buyFree = $state(false);
	let buyDiscount = $state(false);
	let buyMarkup = $state(0);
	// What was just bought, to say so.
	let bought = $state('');
	const nuyen = (n: number) => `${n.toLocaleString('en-US')}¥`;

	let pickSpell = $state(false);
	let buyKind = $state<ListKind | null>(null);
	// The weapon, armor or vehicle a bought accessory or mod is fitted to.
	let buyParent = $state<{ id: string; name: string } | null>(null);
	// A picked record whose bonus asks for a choice before it is bought.
	let asking = $state<PickedRecord | null>(null);
	function buy(r: PickedRecord, extra?: string) {
		if (!buyKind) return;
		const what = r.name;
		const send = editor.send([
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
		return send.then((ok) => {
			bought = ok ? what : '';
			return ok;
		});
	}
	/** Open the shop. Free, discount and markup are for one purchase, so they start off. */
	function startBuying(kind: ListKind, parent?: { id: string; name: string }) {
		buyKind = kind;
		buyParent = parent ?? null;
		buyFree = buyDiscount = false;
		buyMarkup = 0;
		bought = '';
		buyOpen = true;
	}
	let buyOpen = $state(false);
	// The grade of bought cyberware and bioware, from the grades the character may pick.
	let grade = $state('Standard');
	const wareGrade = (kind: 'cyberware' | 'bioware') => {
		const list = editor.wareGrades[kind];
		return list.includes(grade) ? grade : (list[0] ?? 'Standard');
	};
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
	const technomancer = $derived(doc.resEnabled && !doc.magEnabled);
</script>

<div class="space-y-4" aria-busy={editor.busy}>
	<!-- The balances, the tabs and what came of the last change stay in view on long pages. -->
	<div
		class="sticky top-[3.625rem] z-20 -mx-4 space-y-2 border-b bg-background/95 px-4 py-2 backdrop-blur"
	>
		<!-- One line on wide screens: the tabs, then the balances. -->
		<div class="space-y-2 xl:flex xl:items-center xl:gap-6 xl:space-y-0">
			{#if career}
				<div class="flex shrink-0 gap-4 xl:order-last" data-testid="balances">
					<button type="button" title="Open the karma log" onclick={() => void openLog('karma')}>
						<span class="text-xs text-muted-foreground">Karma</span>
						<span
							class="font-semibold tabular-nums underline decoration-dotted underline-offset-4"
							data-testid="karma"
						>
							{career.balances.karma}
						</span>
					</button>
					<button type="button" title="Open the nuyen log" onclick={() => void openLog('nuyen')}>
						<span class="text-xs text-muted-foreground">Nuyen</span>
						<span
							class="font-semibold tabular-nums underline decoration-dotted underline-offset-4"
							data-testid="nuyen"
						>
							{nuyen(career.balances.nuyen)}
						</span>
					</button>
					<span class="self-center text-xs text-muted-foreground">
						{career.balances.karmaEarned} karma earned
					</span>
				</div>
			{/if}
			<TabList
				tabs={tabs.map((t) => ({ id: t, label: label(t) }))}
				bind:value={tab}
				label="Career"
				class="xl:min-w-0 xl:flex-1"
			/>
		</div>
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
		{#if bought}
			<p role="status" class="rounded-md bg-accent px-3 py-2 text-sm text-accent-foreground">
				Bought {bought}.
			</p>
		{/if}
	</div>

	<!-- The logs are two tables side by side, so they get the whole width. -->
	<div
		class={tab === 'Log'
			? undefined
			: 'xl:grid xl:grid-cols-[minmax(0,1fr)_18rem] xl:items-start xl:gap-x-8'}
	>
		<div role="tabpanel" aria-label={label(tab)} bind:this={panel} class="min-w-0 scroll-mt-40">
			{#if tab === 'Advance' && costs}
				<AdvanceSection {editor} onlog={() => void openLog('karma')} />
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
								<Button
									size="sm"
									variant="outline"
									type="button"
									onclick={() => (pickSpell = true)}
								>
									{doc.magician
										? `Learn spell (${costs.spell})`
										: `Learn form (${costs.complexForm})`}
								</Button>
							</div>
							<ul class="gap-x-8 text-sm md:columns-2" data-testid="known-spells">
								{#each doc.magician ? doc.spells : doc.complexForms as s (s.id)}
									<li class="break-inside-avoid border-b py-1.5">{s.name}</li>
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
				<div class="grid grid-cols-2 gap-2 md:grid-cols-4">
					{#each BUY as b (b.kind)}
						<Button variant="outline" type="button" onclick={() => startBuying(b.kind)}>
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
				<p class="mt-6 text-sm text-muted-foreground">
					To sell something, or to buy an accessory or mod for it, open it on the
					<button
						type="button"
						class="text-primary underline underline-offset-2"
						onclick={() => (tab = 'Gear')}
					>
						Gear tab
					</button>.
				</p>
			{:else if tab === 'Gear'}
				<GearTab {editor} onbuy={startBuying} />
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
				<ExpenseLog {editor} />
			{/if}
		</div>
		{#if tab !== 'Log'}
			<LiveTotals
				{sheet}
				class="hidden xl:sticky xl:top-[7.75rem] xl:block xl:max-h-[calc(100dvh-8.5rem)] xl:overflow-y-auto"
			/>
		{/if}
	</div>
</div>

<RecordPicker
	bind:open={pickSpell}
	title={doc.magician ? 'Spell' : 'Complex form'}
	characterId={editor.id}
	kind={doc.magician ? 'spell' : 'complexForm'}
	description={career ? `${career.balances.karma} karma left` : undefined}
	several
	error={editor.error}
	onpick={(r: PickedRecord) =>
		editor.send([
			{ type: doc.magician ? 'learnSpell' : 'learnComplexForm', name: r.name, sourceId: r.id }
		])}
/>
{#snippet purchaseOptions()}
	<div class="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm" data-testid="purchase-options">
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
		{#if buyKind === 'cyberware' || buyKind === 'bioware'}
			<label class="flex items-center gap-2">
				Grade
				<select
					class="h-9 rounded-md border bg-background px-2 pr-8"
					bind:value={() => wareGrade(buyKind as 'cyberware' | 'bioware'), (g) => (grade = g)}
				>
					{#each editor.wareGrades[buyKind].length ? editor.wareGrades[buyKind] : ['Standard'] as g (g)}
						<option value={g}>{g}</option>
					{/each}
				</select>
			</label>
		{/if}
	</div>
{/snippet}
{#if buyKind}
	<RecordPicker
		bind:open={buyOpen}
		title={buyParent ? `Buy for ${buyParent.name}` : `Buy ${buyKind}`}
		characterId={editor.id}
		kind={buyKind}
		parentId={buyParent?.id}
		options={purchaseOptions}
		description={career ? `${nuyen(career.balances.nuyen)} left` : undefined}
		several
		error={editor.error}
		onpick={(r: PickedRecord) => {
			const p = r.prompt;
			if (p && !(p.kind === 'choice' && p.options.length === 1)) asking = r;
			else return buy(r);
		}}
	/>
{/if}
<PromptSheet bind:record={asking} verb="Buy" onanswer={(r: PickedRecord, a: string) => buy(r, a)} />
