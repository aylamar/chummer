<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- The pop-up of blocked.svelte.ts, beside the greyed-out button it is about. -->
<script lang="ts">
	import { hideHint, hint } from './blocked.svelte.ts';

	const GAP = 6;
	const EDGE = 8;
	let box = $state<HTMLElement>();
	let place = $state<{ left: number; top: number } | null>(null);
	/** Where the button was when the pop-up was placed. */
	let from = { left: 0, top: 0 };

	$effect(() => {
		const shown = hint.shown;
		if (!shown || !box) {
			place = null;
			return;
		}
		const b = shown.button.getBoundingClientRect();
		from = b;
		const { offsetWidth: w, offsetHeight: h } = box;
		const left = b.left + b.width / 2 - w / 2;
		const above = b.top - h - GAP;
		place = {
			left: Math.max(EDGE, Math.min(left, document.documentElement.clientWidth - w - EDGE)),
			top: above >= EDGE ? above : b.bottom + GAP
		};
	});

	/** Browsers report a scroll late, also one from before the tap, so look whether the button moved. */
	function scrolled() {
		const b = hint.shown?.button.getBoundingClientRect();
		if (b && (Math.abs(b.left - from.left) > 1 || Math.abs(b.top - from.top) > 1)) hideHint();
	}
</script>

<svelte:window
	onpointerdowncapture={() => hideHint()}
	onkeydown={(e: KeyboardEvent) => e.key === 'Escape' && hideHint()}
	onresize={() => hideHint()}
/>
<svelte:document onscrollcapture={scrolled} />

{#if hint.shown}
	<!-- Screen readers get the reason from the button's own description. -->
	<div
		bind:this={box}
		aria-hidden="true"
		data-testid="blocked-hint"
		class="pointer-events-none fixed top-0 left-0 z-80 w-max max-w-64 rounded-md bg-foreground px-3 py-2 text-sm text-background shadow-lg"
		style:left={place && `${place.left}px`}
		style:top={place && `${place.top}px`}
		style:visibility={place ? undefined : 'hidden'}
	>
		{hint.shown.text}
	</div>
{/if}
