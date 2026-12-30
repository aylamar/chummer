<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	When a session starts, in the reader's time zone, and how far off that is. The server does not know
	the time zone, so until the page is in the browser this says it in UTC.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import { sessionAway, sessionTime } from '#lib/session-time.ts';

	let { at }: { at: string } = $props();
	let now = $state.raw<Date>();
	onMount(() => {
		now = new Date();
		const timer = setInterval(() => (now = new Date()), 60_000);
		return () => clearInterval(timer);
	});
</script>

<time datetime={at} class="block font-semibold">
	{now ? sessionTime(at) : sessionTime(at, 'UTC', 'en-US')}
</time>
{#if now}
	<span class="block text-xs text-muted-foreground">{sessionAway(at, now)}</span>
{/if}
