<script lang="ts">
	import BookRef from '#lib/components/books/book-ref.svelte';
	import { skillLimit, type Sheet, type SheetSkill } from '@chummer/engine';
	import { FilterBar, Select } from '#lib/components/ui/index.ts';
	import { matches } from '../search.ts';
	import { poolFormula } from '../formula/formula.svelte.ts';
	import ItemName from './item-name.svelte';
	import PoolValue from './pool-value.svelte';
	import PoolRow from './pool-row.svelte';
	import Section from './section.svelte';

	let { sheet }: { sheet: Sheet } = $props();
	let showUnrated = $state(false);
	let query = $state('');
	let sort = $state<'name' | 'pool' | 'attribute'>('name');
	const searching = $derived(query.trim() !== '');
	const found = (s: SheetSkill) =>
		matches(query, s.name, s.attribute, s.group, ...s.specializations.map((x) => x.name));
	const sorted = (list: SheetSkill[]) =>
		sort === 'name'
			? list
			: list.toSorted((a, b) =>
					sort === 'pool' ? b.pool - a.pool : a.attribute.localeCompare(b.attribute)
				);
	// A search also finds skills without ranks: those are often the ones to default on.
	const active = $derived(
		sorted(sheet.skills.filter((s) => (showUnrated || searching || s.rating > 0) && found(s)))
	);
	const knowledge = $derived(sorted(sheet.knowledgeSkills.filter(found)));
	const detail = (s: SheetSkill) =>
		[
			`${s.attribute} · Rating ${s.rating}`,
			s.group ? `${s.group} group` : '',
			s.specializations.map((x) => `${x.name} (${x.pool})`).join(', ')
		]
			.filter(Boolean)
			.join(' · ');
	const groups = $derived(sheet.skillGroups.filter((g) => g.rating > 0));
	const positive = $derived(sheet.qualities.filter((q) => q.type !== 'Negative'));
	const negative = $derived(sheet.qualities.filter((q) => q.type === 'Negative'));
</script>

<div class="mb-4">
	<FilterBar bind:query label="Search skills">
		{#snippet extra()}
			<Select bind:value={sort} aria-label="Sort skills">
				<option value="name">A to Z</option>
				<option value="pool">Highest pool</option>
				<option value="attribute">By attribute</option>
			</Select>
		{/snippet}
	</FilterBar>
</div>
<div class="grid gap-4 md:grid-cols-2">
	<div class="min-w-0 space-y-4">
		{#if groups.length && !searching}
			<Section title="Skill groups" count={groups.length}>
				<ul class="grid gap-2 sm:grid-cols-2" data-testid="skill-groups">
					{#each groups as g (g.name)}
						<li class="rounded-lg border bg-muted/40 p-2">
							<div class="flex items-baseline justify-between gap-2">
								<span class="font-medium">{g.name}</span>
								<span class="text-lg font-semibold tabular-nums">{g.rating}</span>
							</div>
							<p class="text-xs text-muted-foreground">{g.skills.join(', ')}</p>
							{#if g.broken}
								<p class="mt-1 text-xs text-warning">
									Broken: a member skill has its own ranks, so the group can't be raised as a whole.
								</p>
							{/if}
						</li>
					{/each}
				</ul>
			</Section>
		{/if}
		<Section title="Active skills" count={active.length}>
			<label class="mb-2 flex items-center gap-2 text-sm text-muted-foreground">
				<input type="checkbox" bind:checked={showUnrated} /> Show unrated skills
			</label>
			<div data-testid="active-skills">
				{#each active as s (s.id)}
					<PoolRow
						name={s.name}
						pool={s.pool}
						breakdown={s.breakdown}
						detail={detail(s)}
						roll={skillLimit(s)}
					>
						{#each s.specializations as x (x.name)}
							<p class="mt-1 flex justify-between gap-2">
								With {x.name}
								<PoolValue
									roll={{ dice: x.pool, label: `${s.name} (${x.name})`, ...skillLimit(s) }}
									formulas={poolFormula(
										[...s.breakdown, { label: 'Specialization', value: x.pool - s.pool }],
										x.pool
									)}
								/>
							</p>
						{/each}
					</PoolRow>
				{:else}
					<p class="text-sm text-muted-foreground">
						{searching ? 'No skill matches.' : 'No rated skills.'}
					</p>
				{/each}
			</div>
		</Section>
	</div>
	<div class="min-w-0 space-y-4">
		<Section title="Knowledge and languages" count={knowledge.length}>
			{#each knowledge as s (s.id)}
				<PoolRow
					name={s.name}
					pool={s.native ? 'N' : s.pool}
					breakdown={s.native ? [] : s.breakdown}
					detail={s.native ? `${s.category}, native` : `${s.category} · ${detail(s)}`}
					roll={skillLimit(s)}
				/>
			{:else}
				<p class="text-sm text-muted-foreground">None.</p>
			{/each}
		</Section>
		<Section title="Qualities" count={sheet.qualities.length}>
			<div data-testid="qualities" class="space-y-3 text-sm">
				{#each [{ label: 'Positive', list: positive }, { label: 'Negative', list: negative }] as group (group.label)}
					{#if group.list.length}
						<div>
							<p class="font-medium">{group.label}</p>
							<ul>
								{#each group.list as q (q.id)}
									<li class="flex justify-between gap-2 py-0.5">
										<span>
											<span class={q.suppressedBy ? 'text-muted-foreground line-through' : ''}>
												<ItemName id={q.id}>{q.name}{q.extra ? ` (${q.extra})` : ''}</ItemName>
											</span>
											{#if q.suppressedBy}
												<span class="block text-xs text-muted-foreground">
													Suppressed by {q.suppressedBy}
												</span>
											{/if}
										</span>
										<span class="text-muted-foreground">
											<BookRef source={q.source} page={q.page}>{q.source} {q.page}</BookRef>
										</span>
									</li>
								{/each}
							</ul>
						</div>
					{/if}
				{/each}
			</div>
		</Section>
		{#if sheet.critterPowers.length}
			<Section title="Critter powers" count={sheet.critterPowers.length}>
				<ul data-testid="critter-powers" class="text-sm">
					{#each sheet.critterPowers as c (c.id)}
						<li class="flex justify-between gap-2 py-0.5">
							<span>
								<ItemName id={c.id}>
									{c.name}{c.extra ? ` (${c.extra})` : ''}{c.rating ? ` ${c.rating}` : ''}
								</ItemName>
								{#if c.free}<span class="text-muted-foreground"> (free)</span>{/if}
							</span>
							<span class="text-muted-foreground">
								<BookRef source={c.source} page={c.page}>{c.source} {c.page}</BookRef>
							</span>
						</li>
					{/each}
				</ul>
			</Section>
		{/if}
	</div>
</div>
