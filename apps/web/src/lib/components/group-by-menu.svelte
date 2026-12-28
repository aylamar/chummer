<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { groupBy, GROUP_MODES } from './group-by.svelte.ts';
	import type { GroupMode } from './item-groups.ts';
	import { Select, type FieldEvent } from '#lib/components/ui/index.ts';

	onMount(() => groupBy.restore());
</script>

<label class="flex items-center gap-2 text-sm text-muted-foreground">
	Group by
	<Select
		class="h-9"
		value={groupBy.mode}
		onchange={(e: FieldEvent<HTMLSelectElement>) =>
			groupBy.choose(e.currentTarget.value as GroupMode)}
	>
		{#each GROUP_MODES as m (m.id)}<option value={m.id}>{m.label}</option>{/each}
	</Select>
</label>
