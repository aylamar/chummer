<script lang="ts">
	import type { Snippet } from 'svelte';
	import { cn } from '#lib/utils.ts';

	let {
		variant = 'error',
		children
	}: { variant?: 'error' | 'info' | 'success'; children: Snippet } = $props();
</script>

<div
	role={variant === 'error' ? 'alert' : 'status'}
	class={cn(
		'rounded-md border px-3 py-2 text-sm',
		variant === 'error' && 'border-destructive/50 bg-destructive/10 text-destructive',
		variant === 'info' && 'border-border bg-muted text-foreground',
		variant === 'success' && 'border-primary/40 bg-primary/10 text-foreground'
	)}
>
	{@render children()}
</div>
