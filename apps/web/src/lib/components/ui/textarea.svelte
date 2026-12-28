<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<script lang="ts">
	import type { HTMLTextareaAttributes } from 'svelte/elements';
	import { cn } from '#lib/utils.ts';

	type Props = Omit<HTMLTextareaAttributes, 'value'> & { value?: string | null };

	let { class: className, value = $bindable(), ...rest }: Props = $props();
</script>

<textarea
	bind:value
	class={cn(
		'w-full rounded-md border border-input bg-background px-3 py-2 text-base text-foreground placeholder:text-muted-foreground focus:border-ring focus:ring-1 focus:ring-ring disabled:opacity-50 md:text-sm',
		className
	)}
	{...rest}></textarea>
