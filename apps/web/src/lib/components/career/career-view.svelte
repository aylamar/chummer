<!-- Career mode: spend karma and nuyen, initiate, and keep the expense log with undo. -->
<script lang="ts">
	import { nuyen } from '#lib/rules/numbers.ts';
	import { onMount, tick, untrack } from 'svelte';
	import LiveTotals from '../live-totals.svelte';
	import EffectsSection from '../build/effects-section.svelte';
	import { spellName, type AnyCommand, type ListKind } from '@chummer/engine';
	import { onTabChange } from '../tab-memory.ts';
	import { Alert, Button, TabList } from '#lib/components/ui/index.ts';
	import { Editor, type EditorState, type PickedRecord } from '../build/editor.svelte.ts';
	import type { CharacterTime } from '#lib/server/campaign-time.ts';
	import { karmaSetAside } from '#lib/rules/training.ts';
	import TrainingList from '../campaigns/training-list.svelte';
	import TrainingOffer from '../campaigns/training-offer.svelte';
	import ArrivedNotice from '../campaigns/arrived-notice.svelte';
	import DuesPrompt from '../campaigns/dues-prompt.svelte';
	import { watchEditor } from '../build/watch-editor.ts';
	import BuyPanel from './buy-panel.svelte';
	import LearnPicker from './learn-picker.svelte';
	import { needsKarma } from './needs-karma.ts';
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
	import EditorHeader from '../build/editor-header.svelte';
	import ChangeNotice from '../build/change-notice.svelte';
	import GearTab from './gear-tab.svelte';
	import ReputationSection from './reputation-section.svelte';

	let {
		initial,
		time = null,
		startTab = null,
		openedFrom = null
	}: {
		initial: EditorState;
		/** The character's time in its campaign. */
		time?: CharacterTime | null;
		startTab?: string | null;
		/** The sheet tab whose Edit link was followed. */
		openedFrom?: string | null;
	} = $props();
	// svelte-ignore state_referenced_locally
	let from = $state(openedFrom);
	// svelte-ignore state_referenced_locally
	const editor = new Editor(initial);
	onMount(() => watchEditor(editor, () => time?.stamp ?? ''));
	$effect(() => void editor.adopt(initial));
	const doc = $derived(editor.doc);
	const sheet = $derived(editor.sheet);
	const career = $derived(editor.career);
	const costs = $derived(career?.costs);
	const awakened = $derived(doc.magEnabled || doc.resEnabled);
	const MORE = ['Profile', 'Effects', 'Calendar'];
	const tabs = $derived([
		'Advance',
		'Log',
		...(awakened ? ['Magic'] : []),
		'Gear',
		'Contacts',
		...MORE
	]);
	// The pages opened now and then share one tab.
	const mainTabs = $derived([...tabs.filter((t) => !MORE.includes(t)), 'More']);
	let lastMore = $state('Profile');
	const label = (t: string) => (t === 'Log' ? 'Karma and nuyen' : t);
	// Links open a tab by name; `karma` and `nuyen` open that log.
	const training = $derived(time?.training ?? []);
	const setAside = $derived(karmaSetAside(training));
	const wantsLog = (t: string | null) => t === 'karma' || t === 'nuyen';
	// svelte-ignore state_referenced_locally
	let tab = $state<string>(wantsLog(startTab) ? 'Log' : (tabFrom(startTab, tabs) ?? 'Advance'));
	let panel = $state<HTMLElement>();
	let shownTab = untrack(() => tab);
	$effect(() => {
		if (tab === shownTab) return;
		shownTab = tab;
		from = null;
		if (MORE.includes(tab)) lastMore = tab;
		untrack(() => {
			editor.notice = null;
			onTabChange(tab, panel);
		});
	});
	async function openLog(kind: 'karma' | 'nuyen') {
		tab = 'Log';
		await tick();
		document.getElementById(`${kind}-log`)?.scrollIntoView();
	}
	const arrived = $derived(
		time ? doc.orders.filter((o) => o.arrives <= time.today).map((o) => o.name) : []
	);
	async function openOrders() {
		tab = 'Gear';
		await tick();
		document.getElementById('orders-heading')?.scrollIntoView({ block: 'center' });
	}
	// On a phone the logs are stacked, so a link to the nuyen log scrolls to it.
	onMount(() => {
		if (startTab === 'karma' || startTab === 'nuyen') void openLog(startTab);
	});

	let pickSpell = $state(false);
	let buyKind = $state<ListKind | null>(null);
	// The weapon, armor or vehicle a bought accessory or mod is fitted to.
	let buyParent = $state<{ id: string; name: string } | null>(null);
	/** Open the shop. */
	function startBuying(kind: ListKind, parent?: { id: string; name: string }) {
		buyKind = kind;
		buyParent = parent ?? null;
		buyOpen = true;
	}
	let buyOpen = $state(false);
</script>

<div class="space-y-4" aria-busy={editor.busy}>
	<EditorHeader {editor} fallback="Runner" {tab} {from} />
	<DuesPrompt characterId={editor.id} {time} />
	{#if arrived.length}
		<ArrivedNotice names={arrived} onopen={() => void openOrders()} />
	{/if}
	<TrainingOffer {editor} {time} />
	<!-- The balances, the tabs and any error stay in view on long pages. -->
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
						{career.balances.karmaEarned} karma earned{setAside ? `, ${setAside} set aside` : ''}
					</span>
				</div>
			{/if}
			<TabList
				tabs={mainTabs.map((t) => ({ id: t, label: label(t) }))}
				bind:value={
					() => (MORE.includes(tab) ? 'More' : tab), (t) => (tab = t === 'More' ? lastMore : t)
				}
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
	</div>

	<!-- The logs are two tables side by side, so they get the whole width. -->
	<div
		class={tab === 'Log'
			? undefined
			: 'xl:grid xl:grid-cols-[minmax(0,1fr)_18rem] xl:items-start xl:gap-x-8'}
	>
		<div role="tabpanel" aria-label={label(tab)} bind:this={panel} class="min-w-0 scroll-mt-40">
			{#if MORE.includes(tab)}
				<div class="mb-4">
					<TabList tabs={MORE.map((t) => ({ id: t, label: t }))} bind:value={tab} label="More" />
				</div>
			{/if}
			{#if tab === 'Advance' && costs}
				{#if time && (training.length || time.mode !== 'off')}
					<section class="mb-6 space-y-2" aria-labelledby="training-heading">
						<h3 id="training-heading" class="font-semibold">Training</h3>
						<TrainingList
							characterId={editor.id}
							{training}
							finished={time.waiting?.finished}
							busy={time.busy}
							mode={time.mode}
							manages={time.manages}
							karma={career!.balances.karma}
						/>
					</section>
				{/if}
				<AdvanceSection {editor} onlog={() => void openLog('karma')} />
			{:else if tab === 'Magic' && costs}
				<div class="space-y-6">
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
										? `Learn spell · ${costs.spell} karma`
										: `Learn form · ${costs.complexForm} karma`}
								</Button>
							</div>
							<ul class="gap-x-8 text-sm md:columns-2" data-testid="known-spells">
								{#each doc.magician ? doc.spells : doc.complexForms as s (s.id)}
									<li class="break-inside-avoid border-b py-1.5">
										{doc.magician ? spellName(s) : s.name}
									</li>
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
								blocked={needsKarma(costs.powerPoint, career?.balances.karma)}
								disabled={editor.busy}
								onclick={() => void editor.send([{ type: 'buyPowerPoint' }])}
							>
								Buy one · {costs.powerPoint} karma
							</Button>
						</section>
					{/if}
					{#if doc.magician || doc.technomancer}<SpiritsSection {editor} />{/if}
					{#if doc.magEnabled}<FociSection {editor} />{/if}
					<InitiationSection {editor} />
				</div>
			{:else if tab === 'Gear'}
				<GearTab {editor} {time} onbuy={startBuying} />
			{:else if tab === 'Contacts'}
				<ContactsSection {editor} />
			{:else if tab === 'Effects'}
				<EffectsSection {editor} />
			{:else if tab === 'Calendar'}
				<CalendarSection {editor} campaignDate={time?.today ?? null} />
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

<LearnPicker
	{editor}
	bind:open={pickSpell}
	title={doc.magician ? 'Spell' : 'Complex form'}
	kind={doc.magician ? 'spell' : 'complexForm'}
	several
	command={(r: Pick<PickedRecord, 'id' | 'name'>) => ({
		type: doc.magician ? 'learnSpell' : 'learnComplexForm',
		name: r.name,
		sourceId: r.id
	})}
/>
{#if buyKind}
	<RecordPicker
		bind:open={buyOpen}
		title={buyParent ? `Buy for ${buyParent.name}` : `Buy ${buyKind}`}
		characterId={editor.id}
		kind={buyKind}
		parentId={buyParent?.id}
		description={career ? `${nuyen(career.balances.nuyen)} left` : undefined}
		several
	>
		{#snippet panel(record: PickedRecord, { back, done }: { back: () => void; done: () => void })}
			<BuyPanel
				{editor}
				{record}
				kind={buyKind!}
				parentId={buyParent?.id}
				today={time?.today}
				onback={back}
				onbuy={async (command: AnyCommand) => {
					const ok = await editor.send([command]);
					if (ok) done();
					return ok;
				}}
			/>
		{/snippet}
	</RecordPicker>
{/if}

<ChangeNotice {editor} />
