<script lang="ts">
	import type { AttributeName } from '@chummer/engine';
	import type { Editor } from './editor.svelte.ts';
	import Stepper from './stepper.svelte';

	let { editor }: { editor: Editor } = $props();
	const doc = $derived(editor.doc);
	const priority = $derived(doc.buildMethod === 'Priority' || doc.buildMethod === 'SumtoTen');
	const rows = $derived([...editor.sheet.attributes, ...editor.sheet.specialAttributes]);
	const choice = (a: string) => doc.attributes[a as AttributeName] ?? { base: 0, karma: 0 };
	const set = (abbrev: string, field: 'base' | 'karma', value: number) =>
		void editor.send([{ type: 'setAttribute', abbrev: abbrev as AttributeName, [field]: value }]);
</script>

<ul class="divide-y" data-testid="attribute-editor">
	{#each rows as a (a.abbrev)}
		{@const c = choice(a.abbrev)}
		{@const room = a.totalMaximum - a.value}
		<li class="flex flex-wrap items-center gap-x-4 gap-y-2 py-2">
			<span class="w-24">
				<span class="block font-medium">{a.abbrev}</span>
				<span class="block text-xs text-muted-foreground">
					{a.value} of {a.totalMinimum}–{a.totalMaximum}{a.totalValue !== a.value
						? ` (${a.totalValue})`
						: ''}
				</span>
			</span>
			{#if priority}
				<span class="flex items-center gap-2 text-xs text-muted-foreground">
					Points <Stepper
						label="{a.abbrev} points"
						value={c.base}
						max={c.base + room}
						onchange={(v: number) => set(a.abbrev, 'base', v)}
					/>
				</span>
			{/if}
			<span class="flex items-center gap-2 text-xs text-muted-foreground">
				Karma <Stepper
					label="{a.abbrev} karma"
					value={c.karma}
					max={c.karma + room}
					onchange={(v: number) => set(a.abbrev, 'karma', v)}
				/>
			</span>
		</li>
	{/each}
</ul>
