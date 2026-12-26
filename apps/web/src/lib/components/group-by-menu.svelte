<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { groupBy, GROUP_MODES } from './group-by.svelte.ts';
	import type { GroupMode } from './item-groups.ts';

	onMount(() => groupBy.restore());
</script>

<label class="flex items-center gap-2 text-sm text-muted-foreground">
	Group by
	<select
		class="h-9 rounded-md border bg-background px-2 pr-8 text-sm text-foreground"
		value={groupBy.mode}
		onchange={(e) => groupBy.choose(e.currentTarget.value as GroupMode)}
	>
		{#each GROUP_MODES as m (m.id)}<option value={m.id}>{m.label}</option>{/each}
	</select>
</label>
