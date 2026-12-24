<script lang="ts">
	import type { Command } from '@chummer/engine';
	import { Button, Input, Label } from '#lib/components/ui/index.ts';
	import type { Editor, PickedRecord } from './editor.svelte.ts';
	import RecordPicker from './record-picker.svelte';
	import Stepper from './stepper.svelte';

	let { editor }: { editor: Editor } = $props();
	const doc = $derived(editor.doc);
	const priority = $derived(doc.buildMethod === 'Priority' || doc.buildMethod === 'SumtoTen');
	const CATEGORIES = [
		['metatype', 'Metatype'],
		['attributes', 'Attributes'],
		['special', 'Magic or Resonance'],
		['skills', 'Skills'],
		['resources', 'Resources']
	] as const;
	const TALENTS = ['', 'Magician', 'Mystic Adept', 'Adept', 'Aspected Magician', 'Technomancer'];
	let pickMetatype = $state(false);
	let name = $derived(editor.doc.identity.name);
	const save = (cmd: Command) => void editor.send([cmd]);
</script>

<div class="space-y-6 lg:grid lg:grid-cols-2 lg:items-start lg:space-y-0 lg:gap-x-10 lg:gap-y-6">
	<div class="space-y-6">
		<div class="space-y-2">
			<Label for="char-name">Name</Label>
			<Input
				id="char-name"
				bind:value={name}
				onchange={() => save({ type: 'setIdentity', field: 'name', value: name })}
			/>
		</div>

		<div class="space-y-2">
			<p class="text-sm font-medium">Metatype</p>
			<div class="flex items-center gap-2">
				<span class="flex-1" data-testid="metatype">
					{doc.metatype.name}{doc.metatype.metavariant ? ` (${doc.metatype.metavariant.name})` : ''}
				</span>
				<Button variant="outline" type="button" onclick={() => (pickMetatype = true)}>
					Change
				</Button>
			</div>
		</div>
	</div>
	<div class="space-y-6">
		{#if priority}
			<fieldset class="space-y-3">
				<legend class="text-sm font-medium">Priorities</legend>
				{#each CATEGORIES as [key, label] (key)}
					<div class="flex items-center justify-between gap-2">
						<label for="prio-{key}" class="text-sm">{label}</label>
						<select
							id="prio-{key}"
							class="h-10 rounded-md border bg-background px-2"
							value={doc.priorities?.[key] ?? ''}
							onchange={(e) =>
								save({ type: 'setPriority', category: key, value: e.currentTarget.value })}
						>
							<option value="" disabled>Pick</option>
							{#each ['A', 'B', 'C', 'D', 'E'] as l (l)}<option value={l}>{l}</option>{/each}
						</select>
					</div>
				{/each}
			</fieldset>
		{/if}

		<div class="flex items-center justify-between gap-2">
			<label for="talent" class="text-sm font-medium">Magic or Resonance</label>
			{#if priority}
				<select
					id="talent"
					class="h-10 rounded-md border bg-background px-2"
					value={doc.priorities?.talent ?? ''}
					onchange={(e) => save({ type: 'setTalent', talent: e.currentTarget.value })}
				>
					{#each TALENTS as t (t)}<option value={t}>{t || 'Mundane'}</option>{/each}
				</select>
			{:else}
				<span class="text-sm text-muted-foreground">
					Add the Magician, Adept or Technomancer quality
				</span>
			{/if}
		</div>

		<div class="flex items-center justify-between gap-2">
			<span class="text-sm font-medium">
				Karma for nuyen ({editor.build?.settings.karma.nuyenPerKarma ?? 2000}¥ each)
			</span>
			<Stepper
				label="Karma for nuyen"
				value={doc.nuyenBP}
				max={editor.build?.settings.nuyenMaxKarma ?? 10}
				onchange={(v: number) => save({ type: 'setNuyenKarma', karma: v })}
			/>
		</div>
	</div>
</div>

<RecordPicker
	bind:open={pickMetatype}
	title="Metatype"
	characterId={editor.id}
	kind="metatype"
	onpick={(r: PickedRecord) => save({ type: 'setMetatype', name: r.name })}
/>
