<script lang="ts">
	import { nuyen } from '#lib/rules/numbers.ts';
	import type { Command } from '@chummer/engine';
	import { Button, Select, type FieldEvent } from '#lib/components/ui/index.ts';
	import type { Editor, PickedRecord } from './editor.svelte.ts';
	import NameFields from './name-fields.svelte';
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
	type Category = (typeof CATEGORIES)[number][0];
	const options = $derived(editor.priorityOptions);
	const letterOf = (key: Category) => doc.priorities?.[key]?.[0] ?? '';
	/** Priority builds use each letter once: the other categories that have this one's letter. */
	const sameLetter = (key: Category) =>
		doc.buildMethod === 'Priority' && letterOf(key)
			? CATEGORIES.filter(([k]) => k !== key && letterOf(k) === letterOf(key)).map(([, l]) => l)
			: [];
	/** A type of magic user with what it starts with at the picked letter. */
	function talentLabel(t: string): string {
		if (!t) return 'Mundane';
		if (!options || !letterOf('special')) return t;
		const at = options.talents.find((x) => x.value === t);
		return at ? `${t} (${at.gives})` : `${t} (not at priority ${letterOf('special')})`;
	}
	const TALENTS = ['', 'Magician', 'Mystic Adept', 'Adept', 'Aspected Magician', 'Technomancer'];
	// Chummer's files say "Mundane", or a type that cannot be picked here, such as Explorer.
	const talent = $derived(
		doc.priorities?.talent === 'Mundane' ? '' : (doc.priorities?.talent ?? '')
	);
	const talents = $derived(TALENTS.includes(talent) ? TALENTS : [...TALENTS, talent]);
	let pickMetatype = $state(false);
	const save = (cmd: Command) => void editor.send([cmd]);
</script>

<div class="space-y-6 lg:grid lg:grid-cols-2 lg:items-start lg:space-y-0 lg:gap-x-10 lg:gap-y-6">
	<div class="space-y-6">
		<NameFields {editor} />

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
					{@const twice = sameLetter(key)}
					<div class="space-y-1">
						<div class="space-y-1 sm:flex sm:items-center sm:justify-between sm:gap-3 sm:space-y-0">
							<label for="prio-{key}" class="block shrink-0 text-sm">{label}</label>
							<Select
								id="prio-{key}"
								class={['w-full min-w-0 sm:w-3/5', twice.length && 'border-destructive']}
								aria-invalid={twice.length > 0}
								aria-describedby={twice.length ? `prio-${key}-twice` : undefined}
								value={letterOf(key)}
								onchange={(e: FieldEvent<HTMLSelectElement>) =>
									save({ type: 'setPriority', category: key, value: e.currentTarget.value })}
							>
								<option value="" disabled>Pick</option>
								{#each options?.categories[key] ?? [] as o (o.letter)}
									<option value={o.letter}>{o.letter}: {o.gives}</option>
								{/each}
							</Select>
						</div>
						{#if twice.length}
							<p id="prio-{key}-twice" class="text-xs text-destructive sm:text-right">
								{letterOf(key)} is also used for {twice.join(' and ')}.
							</p>
						{/if}
					</div>
				{/each}
				{#if options?.sum}
					<p
						class={[
							'text-right text-xs',
							options.sum.used > options.sum.available
								? 'text-destructive'
								: 'text-muted-foreground'
						]}
						data-testid="priority-sum"
					>
						Adds up to {options.sum.used} of {options.sum.available} (A is 4, E is 0)
					</p>
				{/if}
			</fieldset>
		{/if}

		<div class="space-y-1 sm:flex sm:items-center sm:justify-between sm:gap-2 sm:space-y-0">
			<label for="talent" class="block shrink-0 text-sm font-medium">Type of magic user</label>
			{#if priority}
				<Select
					id="talent"
					class="w-full min-w-0 sm:w-3/5"
					value={talent}
					onchange={(e: FieldEvent<HTMLSelectElement>) =>
						save({ type: 'setTalent', talent: e.currentTarget.value })}
				>
					{#each talents as t (t)}<option value={t}>{talentLabel(t)}</option>{/each}
				</Select>
			{:else}
				<span class="text-sm text-muted-foreground">
					Add the Magician, Adept or Technomancer quality
				</span>
			{/if}
		</div>

		<div class="flex items-center justify-between gap-2">
			<span class="text-sm font-medium">
				Karma for nuyen ({nuyen(editor.build?.settings.karma.nuyenPerKarma ?? 2000)} each)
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
