<!-- Bound spirits (magicians) or registered sprites (technomancers): type, Force, services owed. -->
<script lang="ts">
	import LinkedCharacter from './linked-character.svelte';
	import { Button, Select } from '#lib/components/ui/index.ts';
	import type { Editor } from './editor.svelte.ts';
	import Stepper from './stepper.svelte';

	let { editor }: { editor: Editor } = $props();
	const options = $derived(editor.spiritOptions ?? { kind: 'Spirit' as const, names: [] });
	const sprite = $derived(options.kind === 'Sprite');
	const title = $derived(sprite ? 'Registered sprites' : 'Bound spirits');
	let pick = $state('');
	const chosen = $derived(options.names.includes(pick) ? pick : '');
</script>

<section class="space-y-2" data-testid="spirits">
	<h3 class="font-semibold">{title}</h3>
	<ul class="divide-y">
		{#each editor.doc.spirits as s (s.id)}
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
						{sprite ? 'Level' : 'Force'}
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
					{#each options.names as name (name)}<option value={name}>{name}</option>{/each}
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
		<p class="text-sm text-muted-foreground">Choose a tradition first.</p>
	{/if}
</section>
