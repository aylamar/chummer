<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- What a rules record does: effects in plain English, its named values and the data's own notes. -->
<script lang="ts">
	import type { RecordInfo } from '@chummer/engine';

	let { info }: { info: RecordInfo } = $props();
</script>

{#if info.effects.length}
	<ul class="list-disc space-y-1 pl-5 text-sm" aria-label="What it does" data-testid="effects">
		{#each info.effects as e, i (i)}<li>{e}</li>{/each}
	</ul>
{/if}
{#if info.stats.length}
	<dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
		{#each info.stats as s (s.label)}
			<dt class="text-muted-foreground">{s.label}</dt>
			<dd>{s.value}</dd>
		{/each}
	</dl>
{/if}
{#each info.texts as t (t.label)}
	<div class="text-sm">
		<p class="font-medium">{t.label}</p>
		<p class="whitespace-pre-line">{t.text}</p>
	</div>
{/each}
