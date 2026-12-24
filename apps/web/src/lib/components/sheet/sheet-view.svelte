<!-- The character sheet: header and tabs. Read-only unless `editable`. -->
<script lang="ts">
	import type { Sheet } from '@chummer/engine';
	import { untrack } from 'svelte';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import { Button, TabList } from '#lib/components/ui/index.ts';
	import { page } from '$app/state';
	import { editLink, tabFrom } from '../edit-links.ts';
	import { onTabChange } from '../tab-memory.ts';
	import GearTab from './gear-tab.svelte';
	import MagicTab from './magic-tab.svelte';
	import NotesTab from './notes-tab.svelte';
	import OverviewTab from './overview-tab.svelte';
	import SkillsTab from './skills-tab.svelte';

	let {
		sheet,
		editable = false,
		editBase = undefined
	}: {
		sheet: Sheet;
		editable?: boolean;
		/** The character's address, when the viewer may edit it. */
		editBase?: string;
	} = $props();

	const tabs = $derived([
		{ id: 'overview', label: 'Overview' },
		{ id: 'skills', label: 'Skills' },
		...(sheet.magic
			? [{ id: 'magic', label: sheet.magic.kind === 'Technomancer' ? 'Resonance' : 'Magic' }]
			: []),
		{ id: 'gear', label: 'Gear' },
		{ id: 'notes', label: 'Notes' }
	]);
	// The address names the open tab, so coming back from the editor returns to it.
	let tab = $state(
		untrack(
			() =>
				tabFrom(
					page.url.searchParams.get('tab'),
					tabs.map((t) => t.id)
				) ?? 'overview'
		)
	);
	let panel = $state<HTMLElement>();
	let shownTab = untrack(() => tab);
	$effect(() => {
		if (tab === shownTab) return;
		shownTab = tab;
		untrack(() => onTabChange(tab, panel));
	});
	const edit = $derived(editBase ? editLink(editBase, sheet.created, tab) : undefined);
</script>

<div class="space-y-4">
	<!-- The edit link stays in view while the sheet scrolls and opens the matching editor tab. -->
	<div
		class="sticky top-[3.625rem] z-10 -mx-4 flex items-center gap-2 border-b bg-background/95 px-4 py-2 backdrop-blur"
	>
		<TabList
			{tabs}
			bind:value={tab}
			label="Sheet sections"
			idPrefix="sheet"
			class="mx-0 min-w-0 flex-1 px-0"
		/>
		{#if edit}
			<Button size="sm" variant="outline" href={edit.href} aria-label={edit.label}>
				<PencilIcon class="size-3.5" /> Edit
			</Button>
		{/if}
	</div>
	<div
		role="tabpanel"
		id="sheet-panel-{tab}"
		aria-labelledby="sheet-tab-{tab}"
		tabindex="0"
		bind:this={panel}
		class="scroll-mt-32"
	>
		{#if tab === 'overview'}
			<OverviewTab {sheet} {editable} {editBase} />
		{:else if tab === 'skills'}
			<SkillsTab {sheet} />
		{:else if tab === 'magic' && sheet.magic}
			<MagicTab {sheet} />
		{:else if tab === 'gear'}
			<GearTab {sheet} />
		{:else}
			<NotesTab {sheet} />
		{/if}
	</div>
</div>
