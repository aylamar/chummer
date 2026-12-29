<script lang="ts">
	import type { Snippet } from 'svelte';
	import LinkRow from '#lib/components/ui/link-row.svelte';

	let { children }: { children: Snippet } = $props();
	const links = [
		{ href: '/admin/users', label: 'Users' },
		{ href: '/admin/characters', label: 'Characters' },
		{ href: '/admin/data', label: 'Rules data' }
	];
</script>

<div class="mb-4"><LinkRow {links} label="Admin" /></div>
{@render children()}
