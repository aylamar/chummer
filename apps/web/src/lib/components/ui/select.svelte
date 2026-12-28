<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- A native dropdown, so phones show their own picker. Takes `<option>`s as its children. -->
<script lang="ts" generics="T">
	import type { HTMLSelectAttributes } from 'svelte/elements';
	import { cn } from '#lib/utils.ts';

	type Props = Omit<HTMLSelectAttributes, 'value' | 'multiple'> & { value?: T };

	let { class: className, value = $bindable(), children, ...rest }: Props = $props();
</script>

<!--
	@tailwindcss/forms draws the arrow inside the right padding, so give widths and heights from
	outside but no padding. iOS zooms into a field with text under 16px: shrink it from md up only.
-->
<select
	bind:value
	class={cn(
		'h-10 rounded-md border border-input bg-background py-0 pr-9 pl-2 text-base text-foreground focus:border-ring focus:ring-1 focus:ring-ring disabled:opacity-50 md:text-sm',
		className
	)}
	{...rest}
>
	{@render children?.()}
</select>
