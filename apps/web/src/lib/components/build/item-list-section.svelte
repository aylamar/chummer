<!-- A list of items of one kind with an add picker, ratings and remove buttons. -->
<script lang="ts">
	import type { Command, ListKind } from '@chummer/engine';
	import { Button, Input, Sheet } from '#lib/components/ui/index.ts';
	import type { Editor, PickedRecord } from './editor.svelte.ts';
	import RecordPicker from './record-picker.svelte';
	import Stepper from './stepper.svelte';

	interface Row {
		id: string;
		name: string;
		detail?: string;
		rating?: number;
		maxRating?: number;
		/** Items fitted to this one (accessories, mods). */
		children?: { id: string; name: string; detail?: string }[];
		/** Added by another item: it goes with that item and cannot be removed alone. */
		fixed?: boolean;
		/** A yes/no setting of the item, e.g. prototype transhuman ware. */
		toggle?: {
			label: string;
			on: boolean;
			set: (on: boolean) => Partial<Extract<Command, { type: 'updateItem' }>>;
		};
	}
	let {
		editor,
		title,
		kind,
		rows,
		addLabel = 'Add',
		extra = undefined,
		child = undefined
	}: {
		editor: Editor;
		title: string;
		kind: ListKind;
		rows: Row[];
		addLabel?: string;
		/** Extra fields for the add command, e.g. a cyberware grade. */
		extra?: () => Partial<Extract<Command, { type: 'addItem' }>>;
		/** Items that fit inside a row: weapon accessories, armor or vehicle mods. */
		child?: { kind: ListKind; label: string };
	} = $props();
	// The row whose child picker is open.
	let parent = $state<Row | null>(null);
	let open = $state(false);
	const testid = $derived(`items-${kind}`);
	// A picked record whose bonus asks for a choice (a skill, an attribute or a text), and the answer.
	// `into` is set for an item fitted inside a row (an accessory, a mod, gear in gear).
	interface Target {
		kind: ListKind;
		parentId?: string;
	}
	let asking = $state<(PickedRecord & { into: Target }) | null>(null);
	let answer = $state('');
	function add(r: PickedRecord, into: Target, choice?: string) {
		void editor.send([
			{
				type: 'addItem',
				kind: into.kind,
				name: r.name,
				sourceId: r.id,
				...(choice ? { extra: choice } : {}),
				...(into.parentId ? { parentId: into.parentId } : (extra?.() ?? {}))
			}
		]);
	}
	function picked(r: PickedRecord, into: Target = { kind }) {
		const p = r.prompt;
		if (!p || (p.kind === 'choice' && p.options.length === 1)) return add(r, into);
		asking = { ...r, into };
		answer = p.kind === 'choice' ? (p.options[0] ?? '') : '';
	}
</script>

<section class="space-y-2">
	<div class="flex items-center justify-between">
		<h3 class="font-semibold">{title}</h3>
		<Button size="sm" variant="outline" type="button" onclick={() => (open = true)}>
			{addLabel}
		</Button>
	</div>
	<ul class="divide-y" data-testid={testid}>
		{#each rows as r (r.id)}
			<li class="flex flex-wrap items-center justify-between gap-2 py-2">
				<span class="min-w-0 flex-1">
					<span class="block font-medium">{r.name}</span>
					{#if r.detail}<span class="block text-xs text-muted-foreground">{r.detail}</span>{/if}
				</span>
				{#if r.rating !== undefined && r.maxRating}
					<Stepper
						label="{r.name} rating"
						value={r.rating}
						min={1}
						max={r.maxRating}
						onchange={(v: number) =>
							void editor.send([{ type: 'updateItem', kind, id: r.id, rating: v }])}
					/>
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
				{#if child && r.children?.length}
					<ul
						class="w-full space-y-1 border-l-2 pl-3"
						aria-label="{child.label === 'Accessory'
							? 'Accessories'
							: `${child.label}s`} on {r.name}"
					>
						{#each r.children as c (c.id)}
							<li class="flex items-center justify-between gap-2 text-sm">
								<span class="min-w-0 flex-1">
									{c.name}
									{#if c.detail}<span class="text-xs text-muted-foreground">
											· {c.detail}
										</span>{/if}
								</span>
								<Button
									size="sm"
									variant="ghost"
									type="button"
									aria-label="Remove {c.name} from {r.name}"
									onclick={() =>
										void editor.send([{ type: 'removeItem', kind: child.kind, id: c.id }])}
								>
									Remove
								</Button>
							</li>
						{/each}
					</ul>
				{/if}
			</li>
		{:else}
			<li class="py-2 text-sm text-muted-foreground">None yet.</li>
		{/each}
	</ul>
</section>

<RecordPicker
	bind:open
	{title}
	characterId={editor.id}
	{kind}
	onpick={(r: PickedRecord) => picked(r)}
/>

{#if child}
	<RecordPicker
		bind:open={() => !!parent, (o) => !o && (parent = null)}
		title="{child.label} for {parent?.name ?? ''}"
		characterId={editor.id}
		kind={child.kind}
		parentId={parent?.id}
		onpick={(r: PickedRecord) => {
			const p = parent;
			if (p) picked(r, { kind: child.kind, parentId: p.id });
		}}
	/>
{/if}

<Sheet
	open={!!asking}
	onOpenChange={(o) => !o && (asking = null)}
	title="Choose for {asking?.name ?? ''}"
>
	{#if asking?.prompt}
		{@const p = asking.prompt}
		<form
			class="space-y-3"
			onsubmit={(e) => {
				e.preventDefault();
				if (!answer.trim()) return;
				add(asking!, asking!.into, answer.trim());
				asking = null;
			}}
		>
			<label class="block space-y-1 text-sm">
				<span>{p.label}</span>
				{#if p.kind === 'choice'}
					<select bind:value={answer} class="h-10 w-full rounded-md border bg-background px-2">
						{#each p.options as o (o)}<option value={o}>{o}</option>{/each}
					</select>
				{:else}
					<Input bind:value={answer} maxlength={200} list="prompt-suggestions" required />
					<datalist id="prompt-suggestions">
						{#each p.suggestions as o (o)}<option value={o}></option>{/each}
					</datalist>
				{/if}
			</label>
			<Button type="submit" class="w-full" disabled={!answer.trim()}>Add {asking.name}</Button>
		</form>
	{/if}
</Sheet>
