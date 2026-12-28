<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- A character's portrait, or the first letter of its name in the same box without one. -->
<script lang="ts">
	import type { ClassValue } from 'clsx';
	import { cn } from '#lib/utils.ts';

	let {
		name,
		src = undefined,
		alt = '',
		class: className = undefined,
		...rest
	}: {
		name: string;
		/** The picture. Without it, the initial is shown. */
		src?: string | false | null;
		/** Only where the name is not next to it. */
		alt?: string;
		class?: ClassValue;
		'data-testid'?: string;
	} = $props();

	const box = 'size-10 shrink-0 rounded-md border';
</script>

{#if src}
	<img {src} {alt} class={cn(box, 'object-cover', className)} loading="lazy" {...rest} />
{:else}
	<span
		class={cn(
			box,
			'grid place-items-center bg-muted font-semibold text-muted-foreground',
			className
		)}
		aria-hidden="true"
		{...rest}
	>
		{[...name][0]?.toUpperCase() ?? '?'}
	</span>
{/if}
