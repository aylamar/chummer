<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Spending karma: attributes, skill groups, skills, martial arts and qualities, with search. -->
<script lang="ts">
	import { Button, DisclosureRow, FilterBar, Input } from '#lib/components/ui/index.ts';
	import type { Editor, PickedRecord } from '../build/editor.svelte.ts';
	import PowersProgramsSection from '../build/powers-programs-section.svelte';
	import PromptSheet from '../build/prompt-sheet.svelte';
	import RecordPicker from '../build/record-picker.svelte';
	import { ATTRIBUTE_NAMES } from '../attribute-names.ts';
	import { matches } from '../search.ts';

	let { editor, onlog }: { editor: Editor; onlog: () => void } = $props();
	const doc = $derived(editor.doc);
	const sheet = $derived(editor.sheet);
	const costs = $derived(editor.career!.costs);
	const karma = $derived(editor.career!.balances.karma);

	let query = $state('');
	let section = $state('all');
	let affordable = $state(false);
	const searching = $derived(query.trim() !== '');
	const filtering = $derived(searching || affordable);

	/** Whether a row stays: it matches the search and, if asked, its raise can be paid for now. */
	const keep = (cost: number, ...texts: (string | undefined)[]) =>
		matches(query, ...texts) && (!affordable || (cost >= 0 && cost <= karma));
	const attributes = $derived(
		[...sheet.attributes, ...sheet.specialAttributes].map((a) => ({
			...a,
			cost: costs.attributes[a.abbrev] ?? -1
		}))
	);
	const groups = $derived(
		sheet.skillGroups
			.filter((g) => g.rating > 0)
			.map((g) => ({ ...g, cost: g.broken ? -1 : (costs.skillGroups[g.name] ?? -1) }))
	);
	// Active and knowledge skills in one shape. Specializations name active skills, but knowledge
	// skills by id.
	const active = $derived(
		sheet.skills
			.filter((s) => s.rating > 0)
			.map((s) => ({
				...s,
				key: s.name,
				cost: costs.skills[s.name] ?? -1,
				raise: () => editor.send([{ type: 'improveSkill', name: s.name }])
			}))
	);
	const knowledge = $derived(
		sheet.knowledgeSkills.map((s) => ({
			...s,
			key: s.id,
			cost: s.native ? -1 : (costs.knowledgeSkills[s.id] ?? -1),
			raise: () => editor.send([{ type: 'improveKnowledgeSkill', id: s.id }])
		}))
	);
	type Skill = (typeof active)[number] | (typeof knowledge)[number];
	const keepSkill = (s: Skill) =>
		keep(s.cost, s.name, s.attribute, s.group, ...s.specializations.map((x) => x.name));
	const qualityLabel = (q: (typeof doc.qualities)[number]) =>
		q.extra ? `${q.name} (${q.extra})` : q.name;

	const shown = $derived({
		attributes: attributes.filter((a) => keep(a.cost, a.abbrev, ATTRIBUTE_NAMES[a.abbrev])),
		groups: groups.filter((g) => keep(g.cost, g.name, ...g.skills)),
		skills: active.filter(keepSkill),
		knowledge: knowledge.filter(keepSkill),
		arts: affordable
			? []
			: doc.martialArts.filter((m) => matches(query, m.name, ...m.techniques.map((t) => t.name))),
		qualities: doc.qualities.filter((q) =>
			keep(q.type === 'Negative' ? (costs.buyOff[q.id] ?? -1) : -1, qualityLabel(q))
		)
	});
	const chips = $derived([
		{ id: 'all', label: 'All' },
		{ id: 'attributes', label: 'Attributes' },
		{ id: 'groups', label: 'Skill groups', count: groups.length },
		{ id: 'skills', label: 'Skills', count: active.length },
		{ id: 'knowledge', label: 'Knowledge', count: knowledge.length },
		{ id: 'arts', label: 'Martial arts', count: doc.martialArts.length },
		{ id: 'qualities', label: 'Qualities', count: doc.qualities.length }
	]);
	// While searching or filtering, sections with nothing left go away.
	const show = (id: keyof typeof shown) =>
		(searching || section === 'all' || section === id) && (!filtering || shown[id].length > 0);
	const nothing = $derived(filtering && !(Object.keys(shown) as (keyof typeof shown)[]).some(show));

	const raises = $derived([...attributes, ...groups, ...active, ...knowledge].map((x) => x.cost));
	const cheapest = $derived(Math.min(...raises.filter((c) => c >= 0)));

	let opened = $state<Record<string, boolean>>({});
	let specName = $state<Record<string, string>>({});
	let pickSkill = $state(false);
	let newGroup = $state('');
	const newGroups = $derived(
		editor.skillGroupOptions.filter(
			(g) =>
				!sheet.skillGroups.some((x) => x.name === g.name && x.rating > 0) &&
				(costs.skillGroups[g.name] ?? -1) >= 0
		)
	);
	let pickArt = $state(false);
	// The martial art a picked technique is learned for.
	let techniqueFor = $state<{ id: string; name: string } | null>(null);
	let pickTechnique = $state(false);
	let pickQuality = $state(false);
	// A picked quality whose bonus asks for a choice before it is taken.
	let askingQuality = $state<PickedRecord | null>(null);
	function takeQuality(r: PickedRecord, extra?: string) {
		void editor.send([
			{ type: 'takeQuality', name: r.name, sourceId: r.id, ...(extra ? { extra } : {}) }
		]);
	}
	const raiseText = (cost: number) => (cost < 0 ? 'Max' : `+1 for ${cost}`);
	const short = (cost: number) =>
		!editor.canStart(cost) ? `Needs ${cost - karma} more karma` : undefined;
</script>

{#snippet raise(name: string, cost: number, act: () => unknown, text = raiseText(cost))}
	<Button
		size="sm"
		variant="outline"
		type="button"
		class="h-9 tabular-nums"
		aria-label="Raise {name}: {text}"
		title={short(cost)}
		disabled={cost < 0 || !editor.canStart(cost) || editor.busy}
		onclick={() => void act()}
	>
		{text}
	</Button>
{/snippet}

{#snippet heading(title: string, count?: number)}
	<h3 class="font-semibold">
		{title}
		{#if count !== undefined}<span class="font-normal text-muted-foreground">({count})</span>{/if}
	</h3>
{/snippet}

{#snippet skillRow(s: Skill)}
	{@const specCost = costs.specializations[s.key] ?? 0}
	{@const specs = s.specializations.map((x) => x.name).join(', ')}
	{#if s.native}
		<li class="flex min-h-11 items-center gap-2 py-1.5 pl-6">
			<span class="font-medium">{s.name}</span>
			<span class="text-sm text-muted-foreground">Native</span>
		</li>
	{:else}
		<DisclosureRow
			title={s.name}
			subtitle={[s.attribute, `Rating ${s.rating}`, specs].filter(Boolean).join(' · ')}
			class="break-inside-avoid"
			bind:open={() => opened[s.id] ?? false, (v) => (opened[s.id] = v)}
		>
			{#snippet actions()}{@render raise(s.name, s.cost, s.raise)}{/snippet}
			<p class="text-sm text-muted-foreground">
				Dice pool {s.pool}{s.group ? ` · ${s.group} group` : ''}
			</p>
			<form
				class="flex flex-wrap items-center gap-2"
				aria-label="Learn a specialization of {s.name}"
				onsubmit={(e) => {
					e.preventDefault();
					const name = specName[s.id]?.trim();
					if (!name) return;
					void editor
						.send([{ type: 'learnSpecialization', skill: s.key, name }])
						.then((ok) => ok && (specName[s.id] = ''));
				}}
			>
				<Input
					class="h-9 min-w-0 flex-1"
					bind:value={() => specName[s.id] ?? '', (v) => (specName[s.id] = String(v ?? ''))}
					placeholder="New specialization"
					aria-label="New specialization of {s.name}"
					list="specs-{s.id}"
				/>
				<datalist id="specs-{s.id}">
					{#each s.suggestedSpecializations ?? [] as o (o)}<option value={o}></option>{/each}
				</datalist>
				<Button
					size="sm"
					class="h-9"
					type="submit"
					title={short(specCost)}
					disabled={!specName[s.id]?.trim() || !editor.canStart(specCost) || editor.busy}
				>
					Learn for {specCost}
				</Button>
			</form>
		</DisclosureRow>
	{/if}
{/snippet}

<div class="space-y-6">
	<div class="space-y-2">
		<FilterBar
			bind:query
			label="Find a skill or quality"
			{chips}
			bind:value={
				() => (searching ? 'all' : section),
				(v) => {
					section = v;
					query = '';
				}
			}
		>
			{#snippet extra()}
				<label class="flex shrink-0 items-center gap-2 text-sm">
					<input type="checkbox" bind:checked={affordable} /> Can afford
				</label>
			{/snippet}
		</FilterBar>
		{#if Number.isFinite(cheapest) && karma < cheapest}
			<p class="rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground" data-testid="no-karma">
				{karma} karma left, and the cheapest raise costs {cheapest}.
				<button type="button" class="text-primary underline underline-offset-2" onclick={onlog}>
					Log karma you have earned
				</button>
			</p>
		{/if}
	</div>
	{#if nothing}
		<p class="text-sm text-muted-foreground">
			{searching
				? 'Nothing matches the search.'
				: 'Nothing here can be raised with the karma left.'}
		</p>
	{/if}

	{#if show('attributes')}
		<section class="space-y-2">
			{@render heading('Attributes')}
			<ul class="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
				{#each shown.attributes as a (a.abbrev)}
					<li
						class="flex items-center justify-between gap-2 rounded-lg border bg-card py-2 pr-2 pl-3"
					>
						<span title={ATTRIBUTE_NAMES[a.abbrev]}>
							<span class="block text-xs text-muted-foreground">{a.abbrev}</span>
							<span class="font-semibold tabular-nums">{a.value}</span>
							<span class="text-xs text-muted-foreground tabular-nums">of {a.totalMaximum}</span>
						</span>
						{@render raise(a.abbrev, a.cost, () =>
							editor.send([{ type: 'improveAttribute', abbrev: a.abbrev as never }])
						)}
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	{#if show('groups')}
		<section data-testid="career-skill-groups">
			{@render heading('Skill groups', groups.length)}
			<ul class="gap-x-8 md:columns-2">
				{#each shown.groups as g (g.name)}
					<li class="flex break-inside-avoid items-center justify-between gap-2 border-b py-1.5">
						<span class="min-w-0">
							<span class="font-medium">{g.name}</span>
							<span class="text-sm text-muted-foreground">{g.rating}</span>
							<span class="block truncate text-xs text-muted-foreground">
								{g.broken ? 'Broken: raise its skills one at a time' : g.skills.join(', ')}
							</span>
						</span>
						{@render raise(
							`${g.name} group`,
							g.cost,
							() => editor.send([{ type: 'improveSkillGroup', name: g.name }]),
							g.broken ? 'Broken' : raiseText(g.cost)
						)}
					</li>
				{:else}
					<li class="py-1.5 text-sm text-muted-foreground">No skill groups yet.</li>
				{/each}
			</ul>
			{#if newGroups.length && !filtering}
				<form
					class="mt-2 flex flex-wrap items-end gap-2"
					aria-label="Learn a skill group"
					onsubmit={(e) => {
						e.preventDefault();
						if (!newGroup) return;
						void editor.send([{ type: 'improveSkillGroup', name: newGroup }]);
						newGroup = '';
					}}
				>
					<select
						bind:value={newGroup}
						aria-label="New skill group"
						class="h-9 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm md:max-w-sm"
					>
						<option value="">Choose a group to learn</option>
						{#each newGroups as g (g.name)}
							<option value={g.name}>
								{g.name} ({costs.skillGroups[g.name]} karma)
							</option>
						{/each}
					</select>
					<Button
						size="sm"
						class="h-9"
						type="submit"
						disabled={!newGroup ||
							!editor.canStart(costs.skillGroups[newGroup] ?? 0) ||
							editor.busy}
					>
						Learn group
					</Button>
				</form>
			{/if}
		</section>
	{/if}

	{#if show('skills')}
		<section id="skills" class="scroll-mt-40" data-testid="career-skills">
			<div class="mb-1 flex items-center justify-between">
				{@render heading('Skills', active.length)}
				<Button size="sm" variant="outline" type="button" onclick={() => (pickSkill = true)}>
					Learn skill
				</Button>
			</div>
			<ul class="gap-x-8 md:columns-2 [&>li]:border-b">
				{#each shown.skills as s (s.id)}{@render skillRow(s)}{/each}
			</ul>
		</section>
	{/if}

	{#if show('knowledge')}
		<section data-testid="career-knowledge">
			{@render heading('Knowledge and languages', knowledge.length)}
			<ul class="mt-1 gap-x-8 md:columns-2 [&>li]:border-b">
				{#each shown.knowledge as s (s.id)}{@render skillRow(s)}{:else}
					<li class="py-1.5 text-sm text-muted-foreground">None yet.</li>
				{/each}
			</ul>
		</section>
	{/if}

	{#if show('arts')}
		<section class="space-y-2">
			<div class="flex items-center justify-between">
				{@render heading('Martial arts', doc.martialArts.length)}
				<Button size="sm" variant="outline" type="button" onclick={() => (pickArt = true)}>
					Learn martial art
				</Button>
			</div>
			<ul class="divide-y text-sm" data-testid="martial-arts">
				{#each shown.arts as m (m.id)}
					<li class="py-1.5">
						<div class="flex items-center justify-between gap-2">
							<span class="min-w-0 flex-1 font-medium">{m.name}</span>
							<Button
								size="sm"
								variant="outline"
								type="button"
								aria-label="Learn technique for {m.name}"
								disabled={editor.busy}
								onclick={() => {
									techniqueFor = { id: m.id, name: m.name };
									pickTechnique = true;
								}}
							>
								+ technique{m.techniques.length ? ` (${costs.technique})` : ''}
							</Button>
						</div>
						{#if m.techniques.length}
							<ul class="mt-1 pl-4 text-muted-foreground" aria-label="Techniques of {m.name}">
								{#each m.techniques as t (t.id)}<li>{t.name}</li>{/each}
							</ul>
						{/if}
					</li>
				{:else}
					<li class="py-1.5 text-muted-foreground">None yet.</li>
				{/each}
			</ul>
		</section>
	{/if}

	{#if show('qualities')}
		<section class="space-y-2">
			<div class="flex items-center justify-between">
				{@render heading('Qualities', doc.qualities.length)}
				<Button size="sm" variant="outline" type="button" onclick={() => (pickQuality = true)}>
					Take quality
				</Button>
			</div>
			<p class="text-xs text-muted-foreground">
				Positive qualities cost twice their karma in play; negative ones give none.
			</p>
			<ul class="gap-x-8 text-sm md:columns-2" data-testid="career-qualities">
				{#each shown.qualities as q (q.id)}
					{@const label = qualityLabel(q)}
					{@const fixed = q.origin === 'Metatype' || q.origin === 'Improvement'}
					<li
						class="flex min-h-11 break-inside-avoid items-center justify-between gap-2 border-b py-1.5"
					>
						<span class="min-w-0 flex-1">
							{label}
							<span class="text-xs text-muted-foreground">{q.type.toLowerCase()}</span>
						</span>
						{#if !fixed && q.type === 'Negative'}
							{@const cost = costs.buyOff[q.id] ?? 0}
							<Button
								size="sm"
								variant="outline"
								type="button"
								aria-label="Buy off {label} for {cost}"
								title={short(cost)}
								disabled={cost > karma || editor.busy}
								onclick={() => void editor.send([{ type: 'removeQuality', id: q.id }])}
							>
								Buy off ({cost})
							</Button>
						{:else if !fixed && q.type === 'Positive'}
							<Button
								size="sm"
								variant="ghost"
								type="button"
								aria-label="Remove {label}"
								disabled={editor.busy}
								onclick={() => void editor.send([{ type: 'removeQuality', id: q.id }])}
							>
								Remove
							</Button>
						{/if}
					</li>
				{:else}
					<li class="py-1.5 text-muted-foreground">None yet.</li>
				{/each}
			</ul>
		</section>
	{/if}
	{#if section === 'all' && !filtering}<PowersProgramsSection {editor} />{/if}
</div>

<RecordPicker
	bind:open={pickSkill}
	title="Skill"
	characterId={editor.id}
	kind="skill"
	onpick={(r: PickedRecord) => void editor.send([{ type: 'improveSkill', name: r.name }])}
/>
<RecordPicker
	bind:open={pickArt}
	title="Martial art"
	characterId={editor.id}
	kind="martialArt"
	onpick={(r: PickedRecord) =>
		void editor.send([{ type: 'learnMartialArt', name: r.name, sourceId: r.id }])}
/>
<RecordPicker
	bind:open={pickQuality}
	title="Quality"
	characterId={editor.id}
	kind="quality"
	onpick={(r: PickedRecord) => {
		const p = r.prompt;
		if (p && !(p.kind === 'choice' && p.options.length === 1)) askingQuality = r;
		else takeQuality(r);
	}}
/>
<PromptSheet
	bind:record={askingQuality}
	verb="Take"
	onanswer={(r: PickedRecord, a: string) => takeQuality(r, a)}
/>
{#if techniqueFor}
	<RecordPicker
		bind:open={pickTechnique}
		title="Technique for {techniqueFor.name}"
		characterId={editor.id}
		kind="technique"
		parentId={techniqueFor.id}
		onpick={(r: PickedRecord) =>
			void editor.send([
				{ type: 'learnMartialArt', name: r.name, sourceId: r.id, parentId: techniqueFor!.id }
			])}
	/>
{/if}
