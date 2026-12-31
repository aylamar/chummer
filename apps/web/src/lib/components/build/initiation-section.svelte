<!-- Initiation (or submersion) grades and the metamagics (or echoes) on each. One a grade is free;
     more cost KarmaMetamagic. In play a grade and its metamagics are logged as karma
     expenses, and undone from the log. -->
<script lang="ts">
	import { Button } from '#lib/components/ui/index.ts';
	import type { Editor, PickedRecord } from './editor.svelte.ts';
	import LearnPicker from '../career/learn-picker.svelte';
	import RecordPicker from './record-picker.svelte';

	let { editor }: { editor: Editor } = $props();
	const doc = $derived(editor.doc);
	const technomancer = $derived(doc.resEnabled && !doc.magEnabled);
	const word = $derived(technomancer ? 'Submersion' : 'Initiation');
	const thing = $derived(technomancer ? 'echo' : 'metamagic');
	const grades = $derived(
		doc.initiationGrades
			.filter((g) => g.technomancer === technomancer)
			.toSorted((a, b) => a.grade - b.grade)
	);
	let opts = $state({ group: false, ordeal: false, schooling: false });
	type Mode = 'metamagic' | 'art' | 'enhancement';
	let pickFor = $state<{ id: string; grade: number; mode: Mode } | null>(null);
	const kindOf = (mode: Mode) =>
		mode === 'metamagic' ? (technomancer ? 'echo' : 'metamagic') : mode;
	let picking = $state(false);

	const title = $derived(
		pickFor?.mode === 'art'
			? 'Art'
			: pickFor?.mode === 'enhancement'
				? 'Enhancement'
				: technomancer
					? 'Echo'
					: 'Metamagic'
	);
</script>

<section class="space-y-2" data-testid="initiation">
	<h3 class="font-semibold">{word}</h3>
	<div class="flex flex-wrap items-center gap-4 text-sm">
		<label class="flex items-center gap-2">
			<input type="checkbox" bind:checked={opts.group} /> Group
		</label>
		<label class="flex items-center gap-2">
			<input type="checkbox" bind:checked={opts.ordeal} /> Ordeal
		</label>
		<label class="flex items-center gap-2">
			<input type="checkbox" bind:checked={opts.schooling} /> Schooling
		</label>
	</div>
	<div class="flex flex-wrap gap-2">
		<Button
			size="sm"
			type="button"
			disabled={editor.busy}
			onclick={() =>
				void editor.send([
					doc.created
						? { type: 'initiate', ...opts }
						: { type: 'addInitiationGrade', technomancer, ...opts }
				])}
		>
			{technomancer ? 'Submerge' : 'Initiate'} to grade {grades.length + 1}{editor.career
				? ` · ${editor.career.costs.initiation} karma before discounts`
				: ''}
		</Button>
		{#if grades.length && !doc.created}
			<Button
				size="sm"
				variant="ghost"
				type="button"
				disabled={editor.busy}
				onclick={() => void editor.send([{ type: 'removeInitiationGrade', technomancer }])}
			>
				Take back grade {grades.length}
			</Button>
		{/if}
	</div>
	<ul class="divide-y text-sm">
		{#each grades as g (g.id)}
			{@const list = [
				...doc.metamagics
					.filter((m) => m.grade === g.grade)
					.map((m) => ({ id: m.id, name: m.name, kind: 'metamagic' as const })),
				...(technomancer ? [] : doc.arts)
					.filter((a) => a.grade === g.grade)
					.map((a) => ({ id: a.id, name: `${a.name} (art)`, kind: 'art' as const })),
				...(technomancer ? [] : doc.enhancements)
					.filter((e) => e.grade === g.grade)
					.map((e) => ({
						id: e.id,
						name: `${e.name} (enhancement)`,
						kind: 'enhancement' as const
					}))
			]}
			{@const paid = list.some((m) => m.kind === 'metamagic')}
			<li class="py-1.5">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<span class="min-w-0 flex-1 font-medium">Grade {g.grade}</span>
					<Button
						size="sm"
						variant="outline"
						type="button"
						aria-label="Add {thing} to grade {g.grade}"
						disabled={editor.busy}
						onclick={() => {
							pickFor = { id: g.id, grade: g.grade, mode: 'metamagic' };
							picking = true;
						}}
					>
						Add {thing}{paid ? ` · ${editor.career?.costs.metamagic ?? 15} karma` : ''}
					</Button>
					{#if !technomancer}
						<Button
							size="sm"
							variant="outline"
							type="button"
							aria-label="Add art to grade {g.grade}"
							disabled={editor.busy}
							onclick={() => {
								pickFor = { id: g.id, grade: g.grade, mode: 'art' };
								picking = true;
							}}
						>
							Add art
						</Button>
						{#if doc.adept}
							<Button
								size="sm"
								variant="outline"
								type="button"
								aria-label="Add enhancement to grade {g.grade}"
								disabled={editor.busy}
								onclick={() => {
									pickFor = { id: g.id, grade: g.grade, mode: 'enhancement' };
									picking = true;
								}}
							>
								Add enhancement
							</Button>
						{/if}
					{/if}
				</div>
				{#if list.length}
					<ul class="mt-1 pl-4" aria-label="{word} grade {g.grade}">
						{#each list as m (m.id)}
							<li class="flex items-center justify-between gap-2">
								<span class="text-muted-foreground">{m.name}</span>
								<Button
									size="sm"
									variant="ghost"
									type="button"
									aria-label="Remove {m.name}"
									disabled={editor.busy}
									onclick={() => void editor.send([{ type: 'removeItem', kind: m.kind, id: m.id }])}
								>
									Remove
								</Button>
							</li>
						{/each}
					</ul>
				{/if}
			</li>
		{:else}
			<li class="py-1.5 text-muted-foreground">
				{technomancer ? 'Not submerged yet.' : 'Not initiated yet.'}
			</li>
		{/each}
	</ul>
</section>

{#if pickFor}
	{@const { id, grade, mode } = pickFor}
	{#if doc.created}
		<LearnPicker
			{editor}
			bind:open={picking}
			title="{title} for grade {grade}"
			kind={kindOf(mode)}
			parentId={id}
			command={(r: Pick<PickedRecord, 'id' | 'name'>) => ({
				type: 'learnMetamagic',
				name: r.name,
				sourceId: r.id,
				parentId: id,
				...(mode === 'art' ? { art: true } : {}),
				...(mode === 'enhancement' ? { enhancement: true } : {})
			})}
		/>
	{:else}
		<RecordPicker
			bind:open={picking}
			title="{title} for grade {grade}"
			characterId={editor.id}
			kind={kindOf(mode)}
			parentId={id}
			onpick={(r: PickedRecord) =>
				void editor.send([
					{ type: 'addItem', kind: kindOf(mode), name: r.name, sourceId: r.id, parentId: id }
				])}
		/>
	{/if}
{/if}
