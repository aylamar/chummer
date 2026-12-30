<!-- A list of items of one kind with an add picker, ratings and remove buttons. -->
<script lang="ts">
	import { nuyen } from '#lib/rules/numbers.ts';
	import type { AnyCommand, ListKind } from '@chummer/engine';
	import { Button, DisclosureRow, Input } from '#lib/components/ui/index.ts';
	import BuyPanel from '../career/buy-panel.svelte';
	import ExplainedValue from '../formula/explained-value.svelte';
	import type { Editor, PickedRecord } from './editor.svelte.ts';
	import PromptSheet from './prompt-sheet.svelte';
	import type { Row } from './item-rows.ts';
	import RecordPicker from './record-picker.svelte';
	import Stepper from './stepper.svelte';

	let {
		editor,
		title,
		kind,
		rows,
		addLabel = 'Add',
		grade = undefined,
		child = undefined,
		fold = false,
		total = undefined,
		opens = undefined
	}: {
		editor: Editor;
		title: string;
		kind: ListKind;
		rows: Row[];
		addLabel?: string;
		/** The grade new ware starts at. */
		grade?: string;
		/** Items that fit inside a row: weapon accessories, armor or vehicle mods. */
		child?: { kind: ListKind; label: string };
		/** One line for each row, which opens to its controls, as gear has in play. */
		fold?: boolean;
		/** How many there are, when a search leaves some out. */
		total?: number;
		/** Whether a folded row starts open, for a search that found something inside it. */
		opens?: (r: Row) => boolean;
	} = $props();
	let opened = $state<Record<string, boolean>>({});
	const PRICED = new Set<ListKind>([
		'gear',
		'weapon',
		'armor',
		'cyberware',
		'bioware',
		'vehicle',
		'accessory',
		'armorMod',
		'vehicleMod'
	]);
	// The row whose child picker is open.
	let parent = $state<Row | null>(null);
	let open = $state(false);
	const testid = $derived(`items-${kind}`);
	// A picked record whose bonus asks for a choice (a skill, an attribute, a side or a text).
	// `into` is set for an item fitted inside a row (an accessory, a mod, gear in gear).
	interface Target {
		kind: ListKind;
		parentId?: string;
	}
	let asking = $state<(PickedRecord & { into: Target }) | null>(null);
	function add(r: PickedRecord, into: Target, choice?: string) {
		return editor.send([
			{
				type: 'addItem',
				kind: into.kind,
				name: r.name,
				sourceId: r.id,
				...(choice ? { extra: choice } : {}),
				...(into.parentId ? { parentId: into.parentId } : {})
			}
		]);
	}
	// What there is to spend, shown in the picker.
	const left = $derived.by(() => {
		const pools = editor.build?.pools;
		const rest = (p?: { available: number; used: number }) =>
			p ? Number((p.available - p.used).toFixed(2)) : 0;
		if (!pools) return undefined;
		if (PRICED.has(kind) || kind === 'lifestyle') return `${nuyen(rest(pools.nuyen))} left`;
		if (kind === 'power') return `${rest(pools.powerPoints)} power points left`;
		// Free picks from the priority come first, then karma pays.
		const free =
			kind === 'spell' ? pools.spells : kind === 'complexForm' ? pools.complexForms : undefined;
		return `${free?.available ? `${rest(free)} free left · ` : ''}${rest(pools.karma)} karma left`;
	});
	async function setQuantity(r: Row, input: HTMLInputElement) {
		const qty = Number(input.value);
		const ok =
			Number.isInteger(qty) &&
			qty > 0 &&
			(await editor.send([{ type: 'updateItem', kind, id: r.id, qty }]));
		if (!ok) input.value = String(r.qty);
	}
	function picked(r: PickedRecord, into: Target = { kind }) {
		const p = r.prompt;
		if (!p || (p.kind === 'choice' && p.options.length === 1)) return add(r, into);
		asking = { ...r, into };
		return undefined;
	}
</script>

{#snippet numbersOf(r: Row)}
	{#if r.rating !== undefined && r.maxRating}
		<span class="flex items-center gap-1 text-sm">
			<span class="text-muted-foreground">Rating</span>
			<Stepper
				label="{r.name} rating"
				value={r.rating}
				min={1}
				max={r.maxRating}
				onchange={(v: number) =>
					void editor.send([{ type: 'updateItem', kind, id: r.id, rating: v }])}
			/>
		</span>
	{/if}
	{#if r.qty !== undefined}
		<label class="flex items-center gap-2 text-sm">
			<span class="text-muted-foreground">Quantity</span>
			<Input
				type="number"
				inputmode="numeric"
				class="h-9 w-20 text-right"
				min={1}
				max={10_000}
				aria-label="{r.name} quantity"
				value={r.qty}
				onchange={(e: Event) => void setQuantity(r, e.currentTarget as HTMLInputElement)}
			/>
		</label>
	{/if}
	{#if r.toggle}
		{@const toggle = r.toggle}
		<label class="flex items-center gap-1 text-sm">
			<input
				type="checkbox"
				checked={toggle.on}
				onchange={(e: Event) =>
					void editor.send([
						{
							type: 'updateItem',
							kind,
							id: r.id,
							...toggle.set((e.currentTarget as HTMLInputElement).checked)
						}
					])}
			/>
			{toggle.label}
		</label>
	{/if}
{/snippet}
{#snippet buttonsOf(r: Row)}
	{#if child}
		<Button
			size="sm"
			variant="outline"
			type="button"
			aria-label="Add {child.label.toLowerCase()} to {r.name}"
			onclick={() => (parent = r)}
		>
			+ {child.label}
		</Button>
	{/if}
	{#if !r.fixed}
		<Button
			size="sm"
			variant="ghost"
			type="button"
			aria-label="Remove {r.name}"
			onclick={() => void editor.send([{ type: 'removeItem', kind, id: r.id }])}
		>
			Remove
		</Button>
	{/if}
{/snippet}
{#snippet kidsOf(r: Row)}
	{#if child && r.children?.length}
		<ul
			class="w-full space-y-1 border-l-2 pl-3"
			aria-label="{child.label.endsWith('y')
				? `${child.label.slice(0, -1)}ies`
				: `${child.label}s`} on {r.name}"
		>
			{#each r.children as c (c.id)}
				<li class="flex items-center justify-between gap-2 text-sm">
					<span class="min-w-0 flex-1">
						{c.name}
						{#if c.detail || c.cost}<span class="text-xs text-muted-foreground">
								· {[c.detail, c.cost].filter(Boolean).join(' · ')}
							</span>{/if}
					</span>
					<Button
						size="sm"
						variant="ghost"
						type="button"
						aria-label="Remove {c.name} from {r.name}"
						onclick={() => void editor.send([{ type: 'removeItem', kind: child.kind, id: c.id }])}
					>
						Remove
					</Button>
				</li>
			{/each}
		</ul>
	{/if}
{/snippet}

<section class="space-y-2">
	<div class="flex items-center justify-between">
		<h3 class="font-semibold">
			{title}
			{#if fold}
				<span class="font-normal text-muted-foreground">({total ?? rows.length})</span>
			{/if}
		</h3>
		<Button size="sm" variant="outline" type="button" onclick={() => (open = true)}>
			{addLabel}
		</Button>
	</div>
	{#if fold}
		<ul class="divide-y" data-testid={testid}>
			{#each rows as r (r.id)}
				<DisclosureRow
					title="{r.name}{r.rating ? ` R${r.rating}` : ''}{(r.qty ?? 1) === 1 ? '' : ` ×${r.qty}`}"
					subtitle={[r.detail, r.children?.length ? `${r.children.length} inside` : '', r.cost]
						.filter(Boolean)
						.join(' · ')}
					bind:open={() => opened[r.id] ?? opens?.(r) ?? false, (v) => (opened[r.id] = v)}
				>
					<div class="flex flex-wrap items-center gap-x-5 gap-y-2">
						{@render numbersOf(r)}
					</div>
					{#if r.explain?.formulas.length}
						<p class="text-sm">
							{r.explain.label}
							<ExplainedValue
								title="{r.name}: {r.explain.label}"
								value={r.explain.value}
								formulas={r.explain.formulas}
							/>
						</p>
					{/if}
					{@render kidsOf(r)}
					<div class="flex flex-wrap items-center gap-2">{@render buttonsOf(r)}</div>
				</DisclosureRow>
			{:else}
				<li class="py-2 text-sm text-muted-foreground">None yet.</li>
			{/each}
		</ul>
	{:else}
		<ul class="lg:grid lg:grid-cols-2 lg:gap-x-8" data-testid={testid}>
			{#each rows as r (r.id)}
				{@const numbers = (r.rating !== undefined && !!r.maxRating) || r.qty !== undefined}
				<li class="flex flex-wrap content-center items-center justify-between gap-2 border-b py-2">
					<!-- On a phone the name has its own line above a rating or a quantity. -->
					<span class={['min-w-0 flex-1', numbers && 'basis-full sm:basis-0']}>
						<span class="block font-medium">{r.name}</span>
						{#if r.detail || r.cost}
							<span class="block text-xs text-muted-foreground">
								{r.detail}{#if r.cost}{r.detail ? ' · ' : ''}<span
										class="font-medium whitespace-nowrap text-foreground tabular-nums"
									>
										{r.cost}
									</span>{/if}
							</span>
						{/if}
					</span>
					{@render numbersOf(r)}
					{@render buttonsOf(r)}
					{@render kidsOf(r)}
				</li>
			{:else}
				<li class="py-2 text-sm text-muted-foreground">None yet.</li>
			{/each}
		</ul>
	{/if}
</section>

{#snippet buy(record: PickedRecord, into: Target, back: () => void, done: () => void)}
	<BuyPanel
		{editor}
		{record}
		kind={into.kind}
		parentId={into.parentId}
		startGrade={grade}
		onback={back}
		onbuy={async (command: AnyCommand) => {
			const ok = await editor.send([command]);
			if (ok) done();
			return ok;
		}}
	/>
{/snippet}
{#snippet buyItem(record: PickedRecord, { back, done }: { back: () => void; done: () => void })}
	{@render buy(record, { kind }, back, done)}
{/snippet}
{#snippet buyChild(record: PickedRecord, { back, done }: { back: () => void; done: () => void })}
	{#if child && parent}
		{@render buy(record, { kind: child.kind, parentId: parent.id }, back, done)}
	{/if}
{/snippet}

<RecordPicker
	bind:open
	{title}
	characterId={editor.id}
	{kind}
	description={left}
	several
	error={editor.error}
	panel={PRICED.has(kind) ? buyItem : undefined}
	onpick={(r: PickedRecord) => picked(r)}
/>

{#if child}
	<RecordPicker
		bind:open={() => !!parent, (o) => !o && (parent = null)}
		title="{child.label} for {parent?.name ?? ''}"
		characterId={editor.id}
		kind={child.kind}
		parentId={parent?.id}
		description={left}
		several
		error={editor.error}
		panel={PRICED.has(child.kind) ? buyChild : undefined}
		onpick={(r: PickedRecord) => {
			const p = parent;
			if (p) return picked(r, { kind: child.kind, parentId: p.id });
		}}
	/>
{/if}

<PromptSheet
	bind:record={() => asking, (r) => !r && (asking = null)}
	onanswer={(r: PickedRecord, choice: string) => {
		const into = asking?.into;
		if (into) void add(r, into, choice);
	}}
/>
