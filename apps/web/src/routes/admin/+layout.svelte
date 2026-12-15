<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import { cn } from '#lib/utils.ts';

	let { children }: { children: Snippet } = $props();
	const tabs = [
		{ href: '/admin/users', label: 'Users' },
		{ href: '/admin/characters', label: 'Characters' },
		{ href: '/admin/data', label: 'Rules data' }
	];
</script>

<nav class="mb-4 flex gap-1 border-b" aria-label="Admin">
	{#each tabs as tab (tab.href)}
		{@const active = page.url.pathname.startsWith(tab.href)}
		<a
			href={tab.href}
			class={cn(
				'-mb-px border-b-2 px-3 py-2 text-sm',
				active ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground'
			)}
			aria-current={active ? 'page' : undefined}
		>
			{tab.label}
		</a>
	{/each}
</nav>
{@render children()}
