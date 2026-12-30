<!--
	Bound spirits (magicians) or registered sprites (technomancers): type, Force, services owed and
	optional powers. A custom tradition also picks here which spirit covers each spell category.
-->
<script lang="ts">
	import { optionalPowerCount, SPIRIT_CATEGORIES } from '@chummer/engine';
	import { categoryNames } from '#lib/rules/spirits.ts';
	import LinkedCharacter from './linked-character.svelte';
	import { Button, Select } from '#lib/components/ui/index.ts';
	import type { Editor } from './editor.svelte.ts';
	import Stepper from './stepper.svelte';

	let { editor }: { editor: Editor } = $props();
	const options = $derived(
		editor.spiritOptions ?? { kind: 'Spirit' as const, names: [], custom: [] }
	);
	const sprite = $derived(options.kind === 'Sprite');
	const strength = $derived(sprite ? 'Level' : 'Force');
	const title = $derived(sprite ? 'Registered sprites' : 'Bound spirits');
	const magic = $derived(editor.sheet.magic);
	/** "Spirit of Fire (Combat)": what the character's tradition uses it for. */
	const typeLabel = (name: string) => {
		const covers = categoryNames(magic?.callable.find((s) => s.name === name)?.categories ?? []);
		return covers ? `${name} (${covers})` : name;
	};
	let pick = $state('');
	const chosen = $derived(options.names.includes(pick) ? pick : '');
</script>

<section class="space-y-2" data-testid="spirits">
	<h3 class="font-semibold">{title}</h3>
	{#if options.custom.length}
		<fieldset class="grid gap-2 sm:grid-cols-2" data-testid="tradition-spirits">
			<legend class="pb-1 text-sm text-muted-foreground">
				Which spirit your tradition uses for each spell category
			</legend>
			{#each SPIRIT_CATEGORIES as category (category)}
				<label class="space-y-1 text-sm">
					<span>{categoryNames([category])}</span>
					<Select
						class="w-full"
						disabled={editor.busy}
						value={editor.doc.tradition?.spirits[category] ?? ''}
						onchange={(e: Event & { currentTarget: HTMLSelectElement }) =>
							void editor.send([
								{ type: 'setTraditionSpirit', category, name: e.currentTarget.value }
							])}
					>
						<option value="">None</option>
						{#each options.custom as name (name)}<option value={name}>{name}</option>{/each}
					</Select>
				</label>
			{/each}
		</fieldset>
	{/if}
	<ul class="divide-y">
		{#each editor.doc.spirits as s (s.id)}
			{@const type = magic?.spiritTypes.find((t) => t.name === s.name)}
			{@const most = type ? optionalPowerCount(type, s.force) : 0}
			{@const picked = s.optionalPowers ?? []}
			<li class="space-y-2 py-2">
				<div class="flex items-center justify-between gap-2">
					<span class="font-medium">{s.name}</span>
					<Button
						size="sm"
						variant="ghost"
						type="button"
						aria-label="Remove {s.name}"
						onclick={() => void editor.send([{ type: 'removeSpirit', id: s.id }])}
					>
						Remove
					</Button>
				</div>
				<div class="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
					<span class="flex items-center gap-2">
						{strength}
						<Stepper
							label="{s.name} {sprite ? 'level' : 'Force'}"
							value={s.force}
							min={1}
							max={20}
							onchange={(v: number) =>
								void editor.send([{ type: 'updateSpirit', id: s.id, force: v }])}
						/>
					</span>
					<span class="flex items-center gap-2">
						{sprite ? 'Tasks' : 'Services'}
						<Stepper
							label="{s.name} {sprite ? 'tasks' : 'services'}"
							value={s.services}
							min={1}
							max={50}
							onchange={(v: number) =>
								void editor.send([{ type: 'updateSpirit', id: s.id, services: v }])}
						/>
					</span>
					{#if !sprite}
						<label class="flex items-center gap-2">
							<input
								type="checkbox"
								class="size-5"
								checked={s.fettered}
								onchange={(e) =>
									void editor.send([
										{ type: 'updateSpirit', id: s.id, fettered: e.currentTarget.checked }
									])}
							/>
							Fettered
						</label>
					{/if}
					<LinkedCharacter
						{editor}
						label={s.name}
						value={s.linkedCharacter}
						onchange={(linkedCharacter: string | null) =>
							void editor.send([{ type: 'updateSpirit', id: s.id, linkedCharacter }])}
					/>
				</div>
				{#if type && (most > 0 || picked.length)}
					<div class="space-y-1.5 text-sm" role="group" aria-label="Optional powers of {s.name}">
						<p class="text-muted-foreground">
							Optional powers: {picked.length} of {most} picked{picked.length > most
								? `. Take off ${picked.length - most}.`
								: ''}
						</p>
						<div class="flex flex-wrap gap-2">
							{#each type.optionalPowers as p (p)}
								{@const on = picked.includes(p)}
								<Button
									type="button"
									size="sm"
									variant="outline"
									class={on ? 'border-primary bg-primary/10 hover:bg-primary/20' : ''}
									aria-pressed={on}
									disabled={editor.busy}
									blocked={!on && picked.length >= most && `It gets ${most} at this ${strength}`}
									onclick={() =>
										void editor.send([
											{
												type: 'updateSpirit',
												id: s.id,
												optionalPowers: on ? picked.filter((x) => x !== p) : [...picked, p]
											}
										])}
								>
									{p}
								</Button>
							{/each}
						</div>
					</div>
				{/if}
			</li>
		{:else}
			<li class="py-2 text-sm text-muted-foreground">None yet.</li>
		{/each}
	</ul>
	{#if options.names.length}
		<div class="flex items-end gap-2">
			<label class="flex-1 space-y-1 text-sm">
				<span>{sprite ? 'Sprite' : 'Spirit'} type</span>
				<Select bind:value={pick} class="w-full">
					<option value="">Choose a {sprite ? 'sprite' : 'spirit'}</option>
					{#each options.names as name (name)}<option value={name}>{typeLabel(name)}</option>{/each}
				</Select>
			</label>
			<Button
				type="button"
				variant="outline"
				blocked={!chosen && `Choose a ${sprite ? 'sprite' : 'spirit'} type first`}
				disabled={editor.busy}
				onclick={() =>
					void editor.send([{ type: 'addSpirit', name: chosen, force: 1, services: 1 }])}
			>
				{sprite ? 'Register' : 'Bind'}
			</Button>
		</div>
	{:else}
		<p class="text-sm text-muted-foreground">
			{options.custom.length ? 'Choose a spirit above first.' : 'Choose a tradition first.'}
		</p>
	{/if}
</section>
