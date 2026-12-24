<!--
	An accessible tab bar (WAI-ARIA tabs pattern): only the selected tab is in the tab order, and
	Left/Right, Home and End move between tabs. Scrolls sideways on narrow screens.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import { cn } from '#lib/utils.ts';

	let {
		tabs,
		value = $bindable(),
		label,
		idPrefix = undefined,
		class: className = ''
	}: {
		tabs: { id: string; label: string }[];
		value: string;
		label: string;
		/** When set, tabs get ids `${idPrefix}-tab-${id}` and control `${idPrefix}-panel-${id}`. */
		idPrefix?: string;
		class?: string;
	} = $props();

	let list: HTMLDivElement | undefined = $state();

	// A link can open a tab that starts out of view on a phone.
	onMount(() => {
		const el = list?.querySelector<HTMLElement>('[aria-selected="true"]');
		if (!list || !el) return;
		const past = el.getBoundingClientRect().right - list.getBoundingClientRect().right;
		if (past > 0) list.scrollLeft += past + 16;
	});

	function onkeydown(e: KeyboardEvent) {
		const i = tabs.findIndex((t) => t.id === value);
		let next = -1;
		if (e.key === 'ArrowRight') next = (i + 1) % tabs.length;
		else if (e.key === 'ArrowLeft') next = (i - 1 + tabs.length) % tabs.length;
		else if (e.key === 'Home') next = 0;
		else if (e.key === 'End') next = tabs.length - 1;
		if (next < 0) return;
		e.preventDefault();
		value = tabs[next].id;
		const el = list?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next];
		el?.focus();
		el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	}
</script>

<div
	bind:this={list}
	role="tablist"
	aria-label={label}
	tabindex="-1"
	class={cn('-mx-4 flex [scrollbar-width:none] gap-1 overflow-x-auto px-4', className)}
	{onkeydown}
>
	{#each tabs as t (t.id)}
		{@const selected = value === t.id}
		<button
			role="tab"
			type="button"
			id={idPrefix ? `${idPrefix}-tab-${t.id}` : undefined}
			aria-controls={idPrefix ? `${idPrefix}-panel-${t.id}` : undefined}
			aria-selected={selected}
			tabindex={selected ? 0 : -1}
			class={cn(
				'h-9 shrink-0 rounded-md px-3 text-sm font-medium transition-colors',
				selected
					? 'bg-primary text-primary-foreground shadow-sm'
					: 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
			)}
			onclick={() => (value = t.id)}
		>
			{t.label}
		</button>
	{/each}
</div>
