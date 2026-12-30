<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	The wishlist, in play and while building: things to buy later. What is ticked is tried out
	together: the total, the Essence and what it changes on the sheet, before anything is paid.
-->
<script lang="ts">
	import type { AnyCommand, ListKind, Wish, WishKind, WishPlan } from '@chummer/engine';
	import { nuyen } from '#lib/rules/numbers.ts';
	import { Button, DisclosureRow, Input, Select } from '#lib/components/ui/index.ts';
	import { ATTRIBUTE_NAMES } from '../attribute-names.ts';
	import type { Editor, PickedRecord } from '../build/editor.svelte.ts';
	import RecordPicker from '../build/record-picker.svelte';
	import Stepper from '../build/stepper.svelte';
	import Section from '../sheet/section.svelte';
	import BuyPanel from './buy-panel.svelte';
	import OrderForm from './order-form.svelte';

	let {
		editor,
		today = undefined
	}: {
		editor: Editor;
		/** The day it is in the character's campaign, where things can be ordered for delivery. */
		today?: string;
	} = $props();
	const doc = $derived(editor.doc);
	const wishes = $derived(doc.wishlist);

	let plan = $state.raw<(WishPlan & { version: number }) | null>(null);
	let failed = $state(false);
	let tries = $state(0);
	$effect(() => {
		void tries;
		void editor.version;
		if (!wishes.length) return;
		const stop = new AbortController();
		void (async () => {
			try {
				const res = await fetch(`/api/characters/${editor.id}/wishlist`, { signal: stop.signal });
				if (!res.ok) throw new Error();
				plan = (await res.json()) as typeof plan;
				failed = false;
			} catch {
				if (!stop.signal.aborted) failed = true;
			}
		})();
		return () => stop.abort();
	});
	// Prices from before the latest change stay, dimmed, until the new ones are in.
	const pricing = $derived(!failed && plan?.version !== editor.version);
	const quotes = $derived(new Map(plan?.wishes.map((w) => [w.id, w])));

	const top = $derived(wishes.filter((w) => !wishes.some((p) => p.id === w.parentId)));
	const fittedTo = (id: string) => wishes.filter((w) => w.parentId === id);
	const ticked = $derived(wishes.filter((w) => w.planned));
	const pool = $derived(editor.build?.pools.nuyen);
	const have = $derived(
		editor.career?.balances.nuyen ?? (pool ? Number((pool.available - pool.used).toFixed(2)) : 0)
	);
	const left = $derived(plan ? have - plan.cost : 0);
	const problem = $derived(ticked.find((w) => quotes.get(w.id)?.problem));
	const blocked = $derived(
		!ticked.length
			? 'Tick what to buy first'
			: problem
				? `${problem.name} cannot be bought`
				: editor.career && left < 0
					? `Needs ${nuyen(-left)} more`
					: undefined
	);
	/** Why a wish cannot be bought on its own now. */
	const blockedAlone = (w: Wish) => {
		const q = quotes.get(w.id);
		const parent = wishes.find((p) => p.id === w.parentId);
		if (parent) return `Buy ${parent.name} first, or tick both`;
		if (q?.problem) return `${w.name} cannot be bought`;
		const short = (q?.cost ?? 0) - have;
		return editor.career && short > 0 ? `Needs ${nuyen(short)} more` : undefined;
	};
	/** What is ordered along with a wish: itself and what is ticked for it. */
	const together = (w: Wish): Wish[] => [
		w,
		...fittedTo(w.id).flatMap((p) => (p.planned ? together(p) : []))
	];
	const sum = (w: Wish, of: 'cost' | 'list') =>
		together(w).reduce((n, x) => n + (quotes.get(x.id)?.[of] ?? 0), 0);
	/** Why a wish cannot be ordered now. */
	const blockedOrder = (w: Wish) => {
		const bad = together(w).find((x) => quotes.get(x.id)?.problem);
		if (bad) return `${bad.name} cannot be bought`;
		const short = sum(w, 'cost') - have;
		return short > 0 ? `Needs ${nuyen(short)} more` : undefined;
	};
	/** The wish whose order is being filled in. */
	let ordering = $state('');
	const essence = (n: number) => Number(n.toFixed(2));

	const SHOPS: { kind: WishKind; label: string }[] = [
		{ kind: 'weapon', label: 'Weapon' },
		{ kind: 'armor', label: 'Armor' },
		{ kind: 'gear', label: 'Gear' },
		{ kind: 'cyberware', label: 'Cyberware' },
		{ kind: 'bioware', label: 'Bioware' },
		{ kind: 'vehicle', label: 'Vehicle or drone' }
	];
	const FITS: Partial<Record<string, { kind: WishKind; label: string }>> = {
		weapon: { kind: 'accessory', label: 'accessory' },
		armor: { kind: 'armorMod', label: 'mod' },
		vehicle: { kind: 'vehicleMod', label: 'mod' },
		cyberware: { kind: 'cyberware', label: 'part' },
		gear: { kind: 'gear', label: 'item inside' }
	};
	let shop = $state<{ kind: ListKind; title: string; parentId?: string } | null>(null);
	let open = $state(false);
	function find(kind: ListKind, title: string, parentId?: string) {
		shop = { kind, title, parentId };
		open = true;
	}

	let opened = $state<Record<string, boolean>>({});
	const send = (cmd: AnyCommand) => editor.send([cmd]);
	async function setQuantity(w: Wish, box: number, input: HTMLInputElement) {
		const qty = Number(input.value);
		const ok =
			Number.isInteger(qty) && qty > 0 && (await send({ type: 'updateWish', id: w.id, qty }));
		if (!ok) input.value = String(w.qty ?? box);
	}

	/** The name of the item the character already has that a wish is to be fitted to. */
	const owner = (w: Wish) => {
		if (!w.parentId) return undefined;
		type Owned = { id: string; name: string; children?: readonly Owned[] };
		const nameIn = (list: readonly Owned[]): string | undefined => {
			for (const it of list) {
				const hit = it.id === w.parentId ? it.name : nameIn(it.children ?? []);
				if (hit) return hit;
			}
		};
		return nameIn([
			...[...doc.weapons, ...doc.armor, ...doc.vehicles, ...doc.cyberware, ...doc.gear],
			...doc.orders.flatMap((o) => o.wishes)
		]);
	};
	const titleOf = (w: Wish) => {
		const rating = quotes.get(w.id)?.rating && (w.rating ?? quotes.get(w.id)!.rating!.min);
		return `${w.name}${w.extra ? ` (${w.extra})` : ''}${rating ? ` R${rating}` : ''}${
			(w.qty ?? 1) > 1 ? ` ×${w.qty}` : ''
		}`;
	};
	function summary(w: Wish): string {
		const q = quotes.get(w.id);
		const on = owner(w);
		return [
			q?.problem ? 'Cannot be bought' : q?.cost !== undefined ? nuyen(q.cost) : '…',
			q?.avail ? `Avail ${q.avail}` : '',
			q?.essence ? `${essence(q.essence)} Essence` : '',
			w.grade && w.grade !== 'Standard' ? w.grade : '',
			on ? `for ${on}` : ''
		]
			.filter(Boolean)
			.join(' · ');
	}
</script>

{#snippet row(w: Wish)}
	{@const q = quotes.get(w.id)}
	{@const parts = fittedTo(w.id)}
	{@const fits = FITS[w.kind]}
	{@const grades =
		(w.kind === 'cyberware' || w.kind === 'bioware') && !w.parentId
			? editor.wareGrades[w.kind]
			: []}
	<li>
		<div class="flex items-start gap-1">
			<label class="grid size-11 shrink-0 place-items-center">
				<input
					type="checkbox"
					aria-label="Tick {w.name}"
					checked={w.planned}
					disabled={editor.busy}
					onchange={(e) => {
						const box = e.currentTarget;
						void send({ type: 'updateWish', id: w.id, planned: box.checked }).then(
							(ok) => ok || (box.checked = w.planned)
						);
					}}
				/>
			</label>
			<ul class="min-w-0 flex-1">
				<DisclosureRow
					title={titleOf(w)}
					subtitle={summary(w)}
					muted={!w.planned}
					bind:open={() => opened[w.id] ?? false, (v) => (opened[w.id] = v)}
				>
					{#snippet actions()}
						<Button
							size="sm"
							variant="outline"
							aria-label="{editor.career ? 'Buy' : 'Add'} only {w.name}"
							blocked={blockedAlone(w)}
							disabled={pricing || failed || editor.busy}
							onclick={() => void send({ type: 'buyWishes', ids: [w.id] })}
						>
							{editor.career ? 'Buy' : 'Add'}
						</Button>
					{/snippet}
					{#if q?.problem}<p class="text-sm text-destructive">{q.problem}</p>{/if}
					{#if q?.stats}<p class="text-sm">{q.stats}</p>{/if}
					{#if q?.rating || q?.box || grades.length > 1}
						<div class="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
							{#if q?.rating}
								<span class="flex items-center gap-2">
									<span class="text-muted-foreground">Rating</span>
									<Stepper
										label="{w.name} rating"
										value={w.rating ?? q.rating.min}
										min={q.rating.min}
										max={q.rating.max}
										onchange={(rating: number) =>
											void send({ type: 'updateWish', id: w.id, rating })}
									/>
								</span>
							{/if}
							{#if q?.box}
								{@const box = q.box}
								<label class="flex items-center gap-2">
									<span class="text-muted-foreground">Quantity</span>
									<Input
										type="number"
										inputmode="numeric"
										class="h-9 w-20 text-right"
										min={box}
										max={10_000}
										step={box}
										aria-label="{w.name} quantity"
										value={w.qty ?? box}
										onchange={(e: Event) =>
											void setQuantity(w, box, e.currentTarget as HTMLInputElement)}
									/>
								</label>
							{/if}
							{#if grades.length > 1}
								<label class="flex items-center gap-2">
									<span class="text-muted-foreground">Grade</span>
									<Select
										class="h-9"
										aria-label="{w.name} grade"
										bind:value={
											() => w.grade ?? 'Standard',
											(grade) => void send({ type: 'updateWish', id: w.id, grade })
										}
									>
										{#each grades as g (g)}<option value={g}>{g}</option>{/each}
									</Select>
								</label>
							{/if}
						</div>
					{/if}
					<div class="flex flex-wrap gap-2">
						{#if fits && !q?.problem}
							<Button
								size="sm"
								variant="outline"
								aria-label="Add {fits.label} to {w.name}"
								onclick={() => find(fits.kind, `Add ${fits.label} to ${w.name}`, w.id)}
							>
								Add {fits.label}
							</Button>
						{/if}
						<Button
							size="sm"
							variant="ghost"
							aria-label="Remove {w.name} from the wishlist"
							disabled={editor.busy}
							onclick={() => void send({ type: 'removeWish', id: w.id })}
						>
							Remove
						</Button>
						{#if today && w.kind !== 'lifestyle' && !q?.problem && !wishes.some((p) => p.id === w.parentId)}
							<Button
								size="sm"
								variant="outline"
								aria-label="Order for delivery: {w.name}"
								aria-expanded={ordering === w.id}
								onclick={() => (ordering = ordering === w.id ? '' : w.id)}
							>
								Order for delivery
							</Button>
						{/if}
					</div>
					{#if today && ordering === w.id && !q?.problem && !wishes.some((p) => p.id === w.parentId)}
						{@const along = together(w).slice(1)}
						{#if along.length}
							<p class="text-sm">Ordered with {along.map((p) => p.name).join(', ')}.</p>
						{/if}
						<OrderForm
							name={w.name}
							price={sum(w, 'list')}
							avail={q?.avail}
							pool={editor.sheet.skills.find((s) => s.name === 'Negotiation')?.pool}
							{today}
							blocked={blockedOrder(w)}
							disabled={pricing || failed || editor.busy}
							onorder={(arrives: string) => void send({ type: 'orderWish', id: w.id, arrives })}
						/>
					{/if}
				</DisclosureRow>
			</ul>
		</div>
		{#if parts.length}
			<ul class="ml-5 border-l pl-1" aria-label="For {w.name}">
				{#each parts as p (p.id)}{@render row(p)}{/each}
			</ul>
		{/if}
	</li>
{/snippet}

<div class="space-y-6" data-testid="wishlist">
	<section class="space-y-3" aria-labelledby="wishlist-heading">
		<div>
			<h3 id="wishlist-heading" class="font-semibold">Wishlist</h3>
			<p class="text-sm text-muted-foreground">
				Keep things to buy later. {editor.career ? 'Buy' : 'Add'} one with its own button, or tick several
				to see what they cost and change together, then {editor.career ? 'buy' : 'add'} just those.
			</p>
		</div>
		<div class="flex flex-wrap gap-2" role="group" aria-label="Add to the wishlist">
			{#each SHOPS as s (s.kind)}
				<Button
					size="sm"
					variant="outline"
					aria-label="Add {s.label.toLowerCase()} to the wishlist"
					onclick={() => find(s.kind, `Add ${s.label.toLowerCase()} to the wishlist`)}
				>
					+ {s.label}
				</Button>
			{/each}
		</div>
		<ul class="divide-y" data-testid="wishes">
			{#each top as w (w.id)}
				{@render row(w)}
			{:else}
				<li class="py-2 text-sm text-muted-foreground">Nothing yet.</li>
			{/each}
		</ul>
	</section>

	{#if wishes.length}
		<Section title="Ticked together ({ticked.length} of {wishes.length})">
			<div class="space-y-4" data-testid="plan">
				{#if failed}
					<p class="text-sm text-destructive" role="alert">
						The prices could not be worked out.
						<button type="button" class="underline" onclick={() => tries++}>Try again</button>
					</p>
				{:else if plan}
					<dl
						class={['grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm', pricing && 'opacity-60']}
						aria-live="polite"
						aria-busy={pricing}
					>
						<dt class="text-lg font-semibold">Total</dt>
						<dd class="text-right text-lg font-semibold tabular-nums" data-testid="plan-total">
							{nuyen(plan.cost)}
						</dd>
						<dt class="text-muted-foreground">Nuyen after</dt>
						<dd class={['text-right tabular-nums', left < 0 && 'text-destructive']}>
							{nuyen(left)}
						</dd>
						<dt class="text-muted-foreground">Essence</dt>
						<dd class="text-right tabular-nums" data-testid="plan-essence">
							{plan.essence.before === plan.essence.after
								? essence(plan.essence.after)
								: `${essence(plan.essence.before)} → ${essence(plan.essence.after)}`}
						</dd>
						{#each plan.changes as c (c.name)}
							<dt class="text-muted-foreground">{ATTRIBUTE_NAMES[c.name] ?? c.name}</dt>
							<dd class="text-right tabular-nums">{c.before} → {c.after}</dd>
						{/each}
					</dl>
					{#if left < 0}
						<p class="text-sm text-destructive">
							{editor.career
								? `You need ${nuyen(-left)} more.`
								: `This is ${nuyen(-left)} over your nuyen.`}
						</p>
					{/if}
					{#each plan.warnings as text, i (i)}
						<p class="text-sm text-destructive">{text}</p>
					{/each}
				{:else}
					<p class="text-sm text-muted-foreground">Working out the prices…</p>
				{/if}
				<Button
					class="w-full"
					{blocked}
					disabled={pricing || failed || editor.busy}
					onclick={() => void send({ type: 'buyWishes', ids: ticked.map((w) => w.id) })}
				>
					{editor.career ? 'Buy' : 'Add'}
					{ticked.length === 1 ? ticked[0].name : `the ${ticked.length} ticked things`}
				</Button>
			</div>
		</Section>
	{/if}
</div>

{#if shop}
	<RecordPicker
		bind:open
		title={shop.title}
		characterId={editor.id}
		kind={shop.kind}
		parentId={shop.parentId}
		description="{nuyen(have)} left"
		several
	>
		{#snippet panel(record: PickedRecord, { back, done }: { back: () => void; done: () => void })}
			<BuyPanel
				{editor}
				{record}
				kind={shop!.kind}
				parentId={shop!.parentId}
				wishing
				onback={back}
				onbuy={async (command: AnyCommand) => {
					const ok = await send(command);
					if (ok) done();
					return ok;
				}}
			/>
		{/snippet}
	</RecordPicker>
{/if}
