<script lang="ts">
	import type { AttributeName } from '@chummer/engine';
	import type { Editor } from './editor.svelte.ts';
	import { ATTRIBUTE_NAMES } from '../attribute-names.ts';
	import Stepper from './stepper.svelte';

	let { editor }: { editor: Editor } = $props();
	const doc = $derived(editor.doc);
	const priority = $derived(doc.buildMethod === 'Priority' || doc.buildMethod === 'SumtoTen');
	const rows = $derived([...editor.sheet.attributes, ...editor.sheet.specialAttributes]);
	const choice = (a: string) => doc.attributes[a as AttributeName] ?? { base: 0, karma: 0 };
	const set = (abbrev: string, field: 'base' | 'karma', value: number) =>
		void editor.send([{ type: 'setAttribute', abbrev: abbrev as AttributeName, [field]: value }]);
</script>

<ul class="lg:grid lg:grid-cols-2 lg:gap-x-8" data-testid="attribute-editor">
	{#each rows as a (a.abbrev)}
		{@const c = choice(a.abbrev)}
		{@const room = a.totalMaximum - a.value}
		<!-- On a phone, points and karma share a line of their own below the name. -->
		<li class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b py-2">
			<span
				class={[
					'lg:min-w-24 lg:flex-1 lg:basis-0',
					priority ? 'basis-full sm:basis-24' : 'min-w-24 flex-1'
				]}
			>
				<span class="block font-medium">
					<abbr title={ATTRIBUTE_NAMES[a.abbrev] ?? a.abbrev} class="no-underline">{a.abbrev}</abbr>
					<span class="text-xs font-normal text-muted-foreground" aria-hidden="true">
						{ATTRIBUTE_NAMES[a.abbrev] ?? ''}
					</span>
				</span>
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
