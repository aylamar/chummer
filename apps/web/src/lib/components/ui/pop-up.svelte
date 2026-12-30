<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	A small box beside the button or number it is about. It only shows something: it lets the pointer
	through, and goes away with the next press, Escape or a scroll.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { cn } from '#lib/utils.ts';

	let {
		anchor,
		onhide,
		testid,
		class: className = '',
		children
	}: {
		anchor: HTMLElement;
		onhide: () => void;
		testid: string;
		class?: string;
		children: Snippet;
	} = $props();

	const GAP = 6;
	const EDGE = 8;
	let box = $state<HTMLElement>();
	let place = $state<{ left: number; top: number } | null>(null);
	/** Where the anchor was when the box was placed. */
	let from = { left: 0, top: 0 };

	$effect(() => {
		if (!box) return;
		const b = anchor.getBoundingClientRect();
		from = b;
		const { offsetWidth: w, offsetHeight: h } = box;
		const { clientWidth, clientHeight } = document.documentElement;
		const left = b.left + b.width / 2 - w / 2;
		const above = b.top - h - GAP;
		const below = Math.max(EDGE, Math.min(b.bottom + GAP, clientHeight - h - EDGE));
		place = {
			left: Math.max(EDGE, Math.min(left, clientWidth - w - EDGE)),
			top: above >= EDGE ? above : below
		};
	});

	/** Browsers report a scroll late, also one from before the tap, so look whether the anchor moved. */
	function scrolled() {
		const b = anchor.getBoundingClientRect();
		if (Math.abs(b.left - from.left) > 1 || Math.abs(b.top - from.top) > 1) onhide();
	}
</script>

<svelte:window
	onpointerdowncapture={onhide}
	onkeydown={(e: KeyboardEvent) => e.key === 'Escape' && onhide()}
	onresize={onhide}
/>
<svelte:document onscrollcapture={scrolled} />

<!-- Screen readers get the same from the anchor's own description. -->
<div
	bind:this={box}
	aria-hidden="true"
	data-testid={testid}
	class={cn(
		'pointer-events-none fixed top-0 left-0 z-80 w-max max-w-64 rounded-md px-3 py-2 text-sm shadow-lg',
		className
	)}
	style:left={place && `${place.left}px`}
	style:top={place && `${place.top}px`}
	style:visibility={place ? undefined : 'hidden'}
>
	{@render children()}
</div>
