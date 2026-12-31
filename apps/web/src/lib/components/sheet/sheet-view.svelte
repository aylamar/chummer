<!-- The character sheet: header and tabs. Read-only unless `editable`. -->
<script lang="ts">
	import type { ItemInfo, Sheet } from '@chummer/engine';
	import { untrack } from 'svelte';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import { Button, TabList } from '#lib/components/ui/index.ts';
	import type { NoteItem } from '#lib/notes.ts';
	import type { MatrixSituation } from '#lib/rules/matrix-situation.ts';
	import type { Description } from '#lib/rules/descriptions.ts';
	import { editLink, tabFrom } from '../edit-links.ts';
	import { inAddress, onTabChange } from '../tab-memory.ts';
	import ActionsTab from './actions-tab.svelte';
	import ContactsTab from './contacts-tab.svelte';
	import ConditionSection from './condition-section.svelte';
	import GearTab from './gear-tab.svelte';
	import HistoryTab from './history-tab.svelte';
	import ItemInfoSheet from './item-info-sheet.svelte';
	import { setItemInfo } from './item-info.ts';
	import LimitsSection from './limits-section.svelte';
	import MagicTab from './magic-tab.svelte';
	import MatrixTab from './matrix-tab.svelte';
	import NotesTab from './notes-tab.svelte';
	import OverviewTab from './overview-tab.svelte';
	import SkillsTab from './skills-tab.svelte';
	import StatusLine from './status-line.svelte';

	let {
		sheet,
		info = {},
		descriptions = {},
		editable = false,
		overwatch = null,
		editBase = undefined,
		campaignId = undefined,
		history = undefined,
		notes = undefined
	}: {
		sheet: Sheet;
		/** What each item does, by item id. */
		info?: Record<string, ItemInfo>;
		/** What people wrote about the items' records, by recordKey. */
		descriptions?: Record<string, Description>;
		editable?: boolean;
		/** The Overwatch Score, or null when the viewer should not know it. */
		overwatch?: number | null;
		/** The character's address, when the viewer may edit it. */
		editBase?: string;
		/** The campaign whose calendar keeps track of the character's healing. */
		campaignId?: string;
		/** The character whose history to show, for its owner and admins. */
		history?: { characterId: string; version: number; inCampaign: boolean };
		/** The player's notes about the character, for the player. */
		notes?: { characterId: string; items: NoteItem[] };
	} = $props();

	let openItem = $state<string>();
	setItemInfo({ get: (id) => info[id], open: (id) => (openItem = id) });
	// Saved here since the page loaded; undefined for a removed one.
	let saved = $state<Record<string, Description | undefined>>({});
	const written = $derived(
		Object.fromEntries(
			Object.entries({ ...descriptions, ...saved }).filter(
				(e): e is [string, Description] => e[1] !== undefined
			)
		)
	);

	const tabs = $derived([
		{ id: 'overview', label: 'Overview' },
		{ id: 'actions', label: 'Actions' },
		{ id: 'skills', label: 'Skills' },
		...(sheet.magic
			? [{ id: 'magic', label: sheet.magic.kind === 'Technomancer' ? 'Resonance' : 'Magic' }]
			: []),
		...(sheet.matrix.persona ? [{ id: 'matrix', label: 'Matrix' }] : []),
		{ id: 'gear', label: 'Gear' },
		{ id: 'contacts', label: 'Contacts' },
		{ id: 'notes', label: 'Notes' },
		...(history ? [{ id: 'history', label: 'History' }] : [])
	]);
	// The address names the open tab, so coming back from the editor returns to it.
	let tab = $state(
		untrack(
			() =>
				tabFrom(
					inAddress('tab'),
					tabs.map((t) => t.id)
				) ?? 'overview'
		)
	);
	// Kept here so that it lasts while the player looks at other tabs.
	let situation = $state<MatrixSituation>({ on: [], noise: 0, fullDefense: false });
	let panel = $state<HTMLElement>();
	let shownTab = untrack(() => tab);
	$effect(() => {
		if (tab === shownTab) return;
		shownTab = tab;
		untrack(() => onTabChange(tab, panel));
	});
	const edit = $derived(
		editBase && tab !== 'history' ? editLink(editBase, sheet.created, tab) : undefined
	);
</script>

<div class="space-y-4">
	<!-- The edit link stays in view while the sheet scrolls and opens the matching editor tab. -->
	<div class="sticky top-[3.625rem] z-10 -mx-4 border-b bg-background/95 px-4 py-2 backdrop-blur">
		<div class="flex items-center gap-2">
			<TabList
				{tabs}
				bind:value={tab}
				label="Sheet sections"
				idPrefix="sheet"
				class="mx-0 min-w-0 flex-1 px-0"
			/>
			{#if edit}
				<Button size="sm" href={edit.href} aria-label={edit.label}>
					<PencilIcon class="size-3.5" /> Edit
				</Button>
			{/if}
		</div>
		{#if tab !== 'overview'}<StatusLine {sheet} {editable} {campaignId} />{/if}
	</div>
	<!-- On wide screens damage, limits and initiative stay beside every tab. The overview has them
		in the same place itself. -->
	<div
		class={tab === 'overview'
			? undefined
			: 'xl:grid xl:grid-cols-[minmax(0,1fr)_20rem] xl:items-start xl:gap-x-6'}
	>
		<div
			role="tabpanel"
			id="sheet-panel-{tab}"
			aria-labelledby="sheet-tab-{tab}"
			tabindex="0"
			bind:this={panel}
			class="min-w-0 scroll-mt-40 xl:scroll-mt-32"
		>
			{#if tab === 'overview'}
				<OverviewTab {sheet} {editable} {campaignId} />
			{:else if tab === 'actions'}
				<ActionsTab {sheet} />
			{:else if tab === 'skills'}
				<SkillsTab {sheet} />
			{:else if tab === 'magic' && sheet.magic}
				<MagicTab {sheet} />
			{:else if tab === 'matrix'}
				<MatrixTab {sheet} {editable} {overwatch} bind:situation />
			{:else if tab === 'gear'}
				<GearTab {sheet} />
			{:else if tab === 'contacts'}
				<ContactsTab {sheet} />
			{:else if tab === 'history' && history}
				<HistoryTab {...history} />
			{:else}
				<NotesTab {sheet} {notes} />
			{/if}
		</div>
		{#if tab !== 'overview'}
			<aside
				aria-label="Condition, limits and initiative"
				class="hidden space-y-4 xl:sticky xl:top-[7.75rem] xl:block xl:max-h-[calc(100dvh-8.5rem)] xl:overflow-y-auto"
				data-testid="sheet-rail"
			>
				<ConditionSection {sheet} {editable} {campaignId} />
				<LimitsSection {sheet} />
			</aside>
		{/if}
	</div>
</div>

<ItemInfoSheet
	bind:openId={openItem}
	{info}
	descriptions={written}
	{editable}
	onsaved={(key: string, d: Description | undefined) => {
		saved[key] = d;
	}}
/>
