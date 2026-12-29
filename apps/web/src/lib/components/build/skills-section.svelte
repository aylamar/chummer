<script lang="ts">
	import { untrack } from 'svelte';
	import type { Command } from '@chummer/engine';
	import { Button, FilterBar, Input, Select } from '#lib/components/ui/index.ts';
	import { matches } from '../search.ts';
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
	// Characters from Chummer carry every skill, most of them at 0. Those stay out of the way until
	// they are asked for. One that is lowered to 0 here stays, so it does not vanish mid-change.
	let query = $state('');
	let show = $state('rated');
	const rated = (x: { base: number; karma: number }) => x.base + x.karma > 0;
	const unratedAtStart = untrack(
		() => new Set([...doc.skills, ...doc.skillGroups].filter((x) => !rated(x)).map((x) => x.name))
	);
	const inUse = (x: { name: string; base: number; karma: number }) =>
		rated(x) ||
		!unratedAtStart.has(x.name) ||
		('specializations' in x && (x.specializations as unknown[]).length > 0);
	const visible = (x: { name: string; base: number; karma: number }, ...texts: string[]) =>
		query.trim() ? matches(query, x.name, ...texts) : show === 'all' || inUse(x);
	const skills = $derived(doc.skills.filter((s) => visible(s, sheetSkill(s.name)?.group ?? '')));
	const ratedSkills = $derived(doc.skills.filter(inUse).length);
	const groupOptions = $derived(
		editor.skillGroupOptions.filter((g) => !groups.some((x) => x.name === g.name))
	);
	const memberText = (skills: string[]) =>
		skills.map((n) => `${n} ${sheetSkill(n)?.rating ?? 0}`).join(', ');
	// Rated groups first, so imported characters' empty groups don't bury them.
	const groups = $derived(
		doc.skillGroups
			.filter((g) => visible(g, ...(groupState(g.name)?.skills ?? [])))
			.sort((a, b) => b.base + b.karma - (a.base + a.karma))
	);
</script>

<div class="space-y-6">
	{#if doc.skills.length > 8}
		<FilterBar
			bind:query
			bind:value={show}
			label="Search skills and groups"
			chips={ratedSkills < doc.skills.length
				? [
						{ id: 'rated', label: 'In use', count: ratedSkills },
						{ id: 'all', label: 'All skills', count: doc.skills.length }
					]
				: []}
		/>
	{/if}
	<section class="space-y-2">
		<h3 class="font-semibold">Skill groups</h3>
		<p class="text-xs text-muted-foreground">
			A group raises every skill in it at once, and costs less than buying them one by one.
		</p>
		<ul class="lg:grid lg:grid-cols-2 lg:gap-x-8" data-testid="skill-group-editor">
			{#each groups as g (g.name)}
				{@const state = groupState(g.name)}
				<li class="space-y-2 border-b py-2">
					<div class="flex items-center justify-between gap-2">
						<span class="font-medium">{g.name}</span>
						<span class="text-sm text-muted-foreground">Rating {g.base + g.karma}</span>
					</div>
					<p class="text-xs text-muted-foreground">
						{memberText(state?.skills ?? [])}
					</p>
					<div
						class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs text-muted-foreground sm:justify-start"
					>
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
				<li class="py-2 text-sm text-muted-foreground">
					{doc.skillGroups.length ? 'No skill group in use.' : 'No skill groups yet.'}
				</li>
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
				<Select bind:value={newGroup} aria-label="Skill group to add" class="min-w-40 flex-1">
					<option value="">Choose a group</option>
					{#each groupOptions as g (g.name)}
						<option value={g.name}>{g.name}: {g.skills.join(', ')}</option>
					{/each}
				</Select>
				<Button type="submit" variant="outline" blocked={!newGroup && 'Choose a group first'}>
					Add group
				</Button>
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
			{#each skills as s (s.name)}
				{@const free = sheetSkill(s.name)?.specializations.filter((x) => x.free) ?? []}
				<!-- One line on desktop: name, pool, then the steppers in columns. -->
				<li
					class="space-y-2 py-2 lg:grid lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center lg:space-y-0 lg:gap-x-4 lg:py-1.5"
				>
					<div class="flex items-center justify-between gap-2">
						<span class="min-w-0 flex-1 font-medium">{s.name}</span>
						<Button
							size="sm"
							variant="ghost"
							type="button"
							aria-label="Specialize {s.name}"
							onclick={() => (specFor = s.name)}
						>
							Specialize
						</Button>
						<span class="text-sm text-muted-foreground tabular-nums">Pool {pool(s.name)}</span>
					</div>
					<div
						class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs text-muted-foreground sm:justify-start"
					>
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
					</div>
					{#if s.specializations.length || free.length}
						<ul class="flex flex-wrap gap-2 text-xs lg:col-span-2 lg:pt-1">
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
							class="flex max-w-lg gap-2 lg:col-span-2 lg:pt-1"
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
				<li class="py-2 text-sm text-muted-foreground">
					{query.trim() ? 'No skill matches.' : 'No skills yet.'}
				</li>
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
			<Select bind:value={knowKind} aria-label="Knowledge skill type">
				{#each ['Street', 'Academic', 'Professional', 'Interest', 'Language'] as k (k)}
					<option value={k}>{k}</option>
				{/each}
			</Select>
			<Button type="submit" variant="outline">Add</Button>
		</form>
		<ul class="lg:grid lg:grid-cols-2 lg:gap-x-8">
			{#each doc.knowledgeSkills as k (k.id)}
				<li class="flex flex-wrap items-center justify-between gap-2 border-b py-2">
					<span class="min-w-0 flex-1">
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
	several
	error={editor.error}
	onpick={(r: PickedRecord) =>
		editor.send([{ type: 'setSkill', name: r.name, ...(priority ? { base: 1 } : { karma: 1 }) }])}
/>
