<script lang="ts">
	import type { Command } from '@chummer/engine';
	import { Button, Input } from '#lib/components/ui/index.ts';
	import type { Editor, PickedRecord } from './editor.svelte.ts';
	import RecordPicker from './record-picker.svelte';
	import Stepper from './stepper.svelte';

	let { editor }: { editor: Editor } = $props();
	const doc = $derived(editor.doc);
	const priority = $derived(doc.buildMethod === 'Priority' || doc.buildMethod === 'SumtoTen');
	const sheetSkill = (name: string) => editor.sheet.skills.find((s) => s.name === name);
	const pool = (name: string) => sheetSkill(name)?.pool ?? 0;
	const knowPool = (id: string) => editor.sheet.knowledgeSkills.find((s) => s.id === id)?.pool ?? 0;
	const send = (cmd: Command) => void editor.send([cmd]);
	let pickSkill = $state(false);
	let specFor = $state('');
	let specName = $state('');
	let knowName = $state('');
	let knowKind = $state('Street');
	let newGroup = $state('');
	const groupState = (name: string) => editor.sheet.skillGroups.find((g) => g.name === name);
	const groupOptions = $derived(
		editor.skillGroupOptions.filter((g) => !doc.skillGroups.some((x) => x.name === g.name))
	);
	const memberText = (skills: string[]) =>
		skills.map((n) => `${n} ${sheetSkill(n)?.rating ?? 0}`).join(', ');
	// Rated groups first, so imported characters' empty groups don't bury them.
	const groups = $derived(
		[...doc.skillGroups].sort((a, b) => b.base + b.karma - (a.base + a.karma))
	);
</script>

<div class="space-y-6">
	<section class="space-y-2">
		<h3 class="font-semibold">Skill groups</h3>
		<p class="text-xs text-muted-foreground">
			A group raises every skill in it at once, and costs less than buying them one by one.
		</p>
		<ul class="divide-y" data-testid="skill-group-editor">
			{#each groups as g (g.name)}
				{@const state = groupState(g.name)}
				<li class="space-y-2 py-2">
					<div class="flex items-center justify-between gap-2">
						<span class="font-medium">{g.name}</span>
						<span class="text-sm text-muted-foreground">Rating {g.base + g.karma}</span>
					</div>
					<p class="text-xs text-muted-foreground">
						{memberText(state?.skills ?? [])}
					</p>
					<div class="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
						{#if priority}
							<span class="flex items-center gap-2">
								Points <Stepper
									label="{g.name} group points"
									value={g.base}
									max={state?.canUsePoints ? 6 - g.karma : g.base}
									onchange={(v: number) => send({ type: 'setSkillGroup', name: g.name, base: v })}
								/>
							</span>
						{/if}
						<span class="flex items-center gap-2">
							Karma <Stepper
								label="{g.name} group karma"
								value={g.karma}
								max={state?.canUseKarma ? 6 - g.base : g.karma}
								onchange={(v: number) => send({ type: 'setSkillGroup', name: g.name, karma: v })}
							/>
						</span>
					</div>
					{#if state && (!state.canUseKarma || (priority && !state.canUsePoints))}
						<p class="text-xs text-warning">
							{state.canUseKarma
								? 'A skill in this group has its own points, so the group takes karma only.'
								: 'A skill in this group is rated above the rest, so the group can’t be raised.'}
						</p>
					{/if}
				</li>
			{:else}
				<li class="py-2 text-sm text-muted-foreground">No skill groups yet.</li>
			{/each}
		</ul>
		{#if groupOptions.length}
			<form
				class="flex flex-wrap gap-2"
				onsubmit={(e) => {
					e.preventDefault();
					if (!newGroup) return;
					const members = editor.skillGroupOptions.find((g) => g.name === newGroup)?.skills ?? [];
					const ownPoints = doc.skills.some((x) => members.includes(x.name) && x.base > 0);
					send(
						priority && !ownPoints
							? { type: 'setSkillGroup', name: newGroup, base: 1 }
							: { type: 'setSkillGroup', name: newGroup, karma: 1 }
					);
					newGroup = '';
				}}
			>
				<select
					bind:value={newGroup}
					aria-label="Skill group to add"
					class="h-10 min-w-40 flex-1 rounded-md border bg-background px-2 text-sm"
				>
					<option value="">Choose a group</option>
					{#each groupOptions as g (g.name)}
						<option value={g.name}>{g.name}: {g.skills.join(', ')}</option>
					{/each}
				</select>
				<Button type="submit" variant="outline" disabled={!newGroup}>Add group</Button>
			</form>
		{/if}
	</section>

	<section class="space-y-2">
		<div class="flex items-center justify-between">
			<h3 class="font-semibold">Active skills</h3>
			<Button size="sm" variant="outline" type="button" onclick={() => (pickSkill = true)}>
				Add skill
			</Button>
		</div>
		<ul class="divide-y" data-testid="skill-editor">
			{#each doc.skills as s (s.name)}
				{@const free = sheetSkill(s.name)?.specializations.filter((x) => x.free) ?? []}
				<li class="space-y-2 py-2">
					<div class="flex items-center justify-between gap-2">
						<span class="font-medium">{s.name}</span>
						<span class="text-sm text-muted-foreground">Pool {pool(s.name)}</span>
					</div>
					<div class="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
						{#if priority}
							<span class="flex items-center gap-2">
								Points <Stepper
									label="{s.name} points"
									value={s.base}
									max={6}
									onchange={(v: number) => send({ type: 'setSkill', name: s.name, base: v })}
								/>
							</span>
						{/if}
						<span class="flex items-center gap-2">
							Karma <Stepper
								label="{s.name} karma"
								value={s.karma}
								max={6 - s.base}
								onchange={(v: number) => send({ type: 'setSkill', name: s.name, karma: v })}
							/>
						</span>
						<Button size="sm" variant="ghost" type="button" onclick={() => (specFor = s.name)}>
							Specialize
						</Button>
					</div>
					{#if s.specializations.length || free.length}
						<ul class="flex flex-wrap gap-2 text-xs">
							{#each free as sp (sp.name)}
								<li class="rounded-full bg-muted px-2 py-1">{sp.name} (free)</li>
							{/each}
							{#each s.specializations as sp (sp.name)}
								<li class="rounded-full bg-muted px-2 py-1">
									{sp.name}
									<button
										type="button"
										aria-label="Remove {sp.name}"
										class="ml-1"
										onclick={() =>
											send({ type: 'removeSpecialization', skill: s.name, name: sp.name })}
									>
										×
									</button>
								</li>
							{/each}
						</ul>
					{/if}
					{#if specFor === s.name}
						<form
							class="flex gap-2"
							onsubmit={(e) => {
								e.preventDefault();
								send({ type: 'addSpecialization', skill: s.name, name: specName });
								specName = '';
								specFor = '';
							}}
						>
							<Input
								bind:value={specName}
								placeholder="Specialization"
								aria-label="Specialization"
								list="spec-options-build"
							/>
							<datalist id="spec-options-build">
								{#each sheetSkill(s.name)?.suggestedSpecializations ?? [] as o (o)}
									<option value={o}></option>
								{/each}
							</datalist>
							<Button type="submit" size="sm">Add</Button>
						</form>
					{/if}
				</li>
			{:else}
				<li class="py-2 text-sm text-muted-foreground">No skills yet.</li>
			{/each}
		</ul>
	</section>

	<section class="space-y-2">
		<h3 class="font-semibold">Knowledge and languages</h3>
		<form
			class="flex flex-wrap gap-2"
			onsubmit={(e) => {
				e.preventDefault();
				send({ type: 'addKnowledgeSkill', name: knowName, kind: knowKind });
				knowName = '';
			}}
		>
			<Input
				bind:value={knowName}
				placeholder="e.g. Seattle Gangs"
				aria-label="Knowledge skill name"
				class="min-w-40 flex-1"
			/>
			<select
				bind:value={knowKind}
				aria-label="Knowledge skill type"
				class="h-10 rounded-md border bg-background px-2"
			>
				{#each ['Street', 'Academic', 'Professional', 'Interest', 'Language'] as k (k)}
					<option value={k}>{k}</option>
				{/each}
			</select>
			<Button type="submit" variant="outline">Add</Button>
		</form>
		<ul class="divide-y">
			{#each doc.knowledgeSkills as k (k.id)}
				<li class="flex flex-wrap items-center justify-between gap-2 py-2">
					<span>
						<span class="block font-medium">{k.name}</span>
						<span class="block text-xs text-muted-foreground">
							{k.type}{k.native ? ', native' : ` · pool ${knowPool(k.id)}`}
						</span>
					</span>
					{#if !k.native}
						<span class="flex items-center gap-2 text-xs text-muted-foreground">
							Points <Stepper
								label="{k.name} points"
								value={k.base}
								max={6}
								onchange={(v: number) => send({ type: 'setKnowledgeSkill', id: k.id, base: v })}
							/>
						</span>
					{/if}
					<Button
						size="sm"
						variant="ghost"
						type="button"
						onclick={() => send({ type: 'removeKnowledgeSkill', id: k.id })}
					>
						Remove
					</Button>
				</li>
			{/each}
		</ul>
	</section>
</div>

<RecordPicker
	bind:open={pickSkill}
	title="Skill"
	characterId={editor.id}
	kind="skill"
	onpick={(r: PickedRecord) =>
		send({ type: 'setSkill', name: r.name, ...(priority ? { base: 1 } : { karma: 1 }) })}
/>
