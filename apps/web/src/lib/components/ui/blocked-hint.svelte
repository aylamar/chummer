<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- The pop-up of blocked.svelte.ts, beside the greyed-out button it is about. -->
<script lang="ts">
	import { hideHint, hint } from './blocked.svelte.ts';
	import PopUp from './pop-up.svelte';
</script>

{#if hint.shown}
	{#key hint.shown}
		<PopUp
			anchor={hint.shown.button}
			onhide={() => hideHint()}
			testid="blocked-hint"
			class="bg-foreground text-background"
		>
			{hint.shown.text}
		</PopUp>
	{/key}
{/if}
