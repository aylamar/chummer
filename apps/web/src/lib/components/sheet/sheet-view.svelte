<!-- The character sheet: header and tabs. Read-only unless `editable`. -->
<script lang="ts">
	import type { Sheet } from '@chummer/engine';
	import { cn } from '#lib/utils.ts';
	import GearTab from './gear-tab.svelte';
	import MagicTab from './magic-tab.svelte';
	import NotesTab from './notes-tab.svelte';
	import OverviewTab from './overview-tab.svelte';
	import SkillsTab from './skills-tab.svelte';

	let { sheet, editable = false }: { sheet: Sheet; editable?: boolean } = $props();

	const tabs = $derived([
		{ id: 'overview', label: 'Overview' },
		{ id: 'skills', label: 'Skills' },
		...(sheet.magic
			? [{ id: 'magic', label: sheet.magic.kind === 'Technomancer' ? 'Resonance' : 'Magic' }]
			: []),
		{ id: 'gear', label: 'Gear' },
		{ id: 'notes', label: 'Notes' }
	]);
	let tab = $state('overview');
</script>

<div class="space-y-4">
	<div
		role="tablist"
		aria-label="Sheet sections"
		class="sticky top-0 z-10 -mx-4 flex gap-1 overflow-x-auto border-b bg-background px-4 py-2"
	>
		{#each tabs as t (t.id)}
			<button
				role="tab"
				type="button"
				id="tab-{t.id}"
				aria-selected={tab === t.id}
				aria-controls="panel-{t.id}"
				class={cn(
					'h-9 shrink-0 rounded-md px-3 text-sm font-medium',
					tab === t.id ? 'bg-primary text-primary-foreground' : 'hover:bg-accent'
				)}
				onclick={() => (tab = t.id)}
			>
				{t.label}
			</button>
		{/each}
	</div>
	<div role="tabpanel" id="panel-{tab}" aria-labelledby="tab-{tab}">
		{#if tab === 'overview'}
			<OverviewTab {sheet} {editable} />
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
