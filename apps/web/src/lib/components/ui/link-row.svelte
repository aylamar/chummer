<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Links between the pages of one section, with the page that is open marked. -->
<script lang="ts">
	import { page } from '$app/state';
	import { cn } from '#lib/utils.ts';
	import { edgeFade } from './edge-fade.ts';
	import { scrollRowTo } from './scroll-to.ts';

	let { links, label }: { links: { href: string; label: string }[]; label: string } = $props();
	let row = $state<HTMLElement>();
	// Also after going to another page of the section, when the row itself stays.
	$effect(() => {
		void page.url.pathname;
		if (row) scrollRowTo(row, row.querySelector('[aria-current]'));
	});
</script>

<nav
	bind:this={row}
	class="-mx-4 flex [scrollbar-width:none] gap-1 overflow-x-auto border-b px-4"
	aria-label={label}
	{@attach edgeFade}
>
	{#each links as l (l.href)}
		{@const active = page.url.pathname === l.href}
		<a
			href={l.href}
			class={cn(
				'shrink-0 border-b-2 px-3 py-2 text-sm whitespace-nowrap',
				active
					? 'border-primary text-foreground'
					: 'border-transparent text-muted-foreground hover:text-foreground'
			)}
			aria-current={active ? 'page' : undefined}
		>
			{l.label}
		</a>
	{/each}
</nav>
