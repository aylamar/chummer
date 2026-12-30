<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	The last step of a purchase, in play and while building: rating, quantity, grade and what the
	item's bonus asks for, with the price for exactly that. The server prices it with the rules that charge for it. Port of the
	purchase forms' Free, Black Market Discount and Markup options.
-->
<script lang="ts">
	import { nuyen } from '#lib/rules/numbers.ts';
	import type { AnyCommand, CareerCommand, ListKind } from '@chummer/engine';
	import { Button, Input, Select } from '#lib/components/ui/index.ts';
	import type { Editor, PickedRecord } from '../build/editor.svelte.ts';
	import { firstAnswer } from '../build/first-answer.ts';
	import PromptField from '../build/prompt-field.svelte';
	import Stepper from '../build/stepper.svelte';
	import OrderForm from './order-form.svelte';

	type Buy = Extract<CareerCommand, { type: 'buy' }>;
	interface Quote {
		cost: number;
		list: number;
		essence?: number;
		rating?: { min: number; max: number };
		box?: number;
	}
	let {
		editor,
		record,
		kind,
		parentId = undefined,
		startGrade = 'Standard',
		wishing = false,
		today = undefined,
		onback,
		onbuy
	}: {
		editor: Editor;
		record: PickedRecord;
		kind: ListKind;
		/** The item it is fitted to. */
		parentId?: string;
		/** The grade ware starts at. */
		startGrade?: string;
		/** Opened from the wishlist: it goes there, and cannot be bought here. */
		wishing?: boolean;
		/** The day it is in the character's campaign, where things can be ordered for delivery. */
		today?: string;
		onback: () => void;
		onbuy: (command: AnyCommand) => Promise<boolean>;
	} = $props();
	// Creation has no log to pay from: items count against the build's nuyen, which may go below zero
	// until the build is finished.
	const creating = $derived(!editor.career);

	const prompt = $derived(
		record.prompt?.kind === 'choice' && record.prompt.options.length < 2 ? undefined : record.prompt
	);
	const grades = $derived(
		(kind === 'cyberware' || kind === 'bioware') && !parentId ? editor.wareGrades[kind] : []
	);
	let answer = $derived(firstAnswer(prompt));
	let rating = $state<number>();
	let qty = $state<number | null>();
	let grade = $derived(grades.includes(startGrade) ? startGrade : (grades[0] ?? 'Standard'));
	let free = $state(false);
	let bought = $state({ discounted: false, stolen: false });
	// The builder remembers these from one item to the next.
	const options = $derived(creating ? editor.purchase : bought);
	let markup = $state<number | null>(0);

	const command = (extra: string): Buy => ({
		type: 'buy',
		item: {
			type: 'addItem',
			kind,
			name: record.name,
			sourceId: record.id,
			...(extra ? { extra } : {}),
			...(rating === undefined ? {} : { rating }),
			...(qty ? { qty } : {}),
			...(grades.length ? { grade } : {}),
			...(parentId ? { parentId } : {}),
			...(options.discounted && editor.sheet.purchase.blackMarketDiscount
				? { discounted: true }
				: {}),
			...(creating && options.stolen && editor.sheet.purchase.stolenAllowance
				? { stolen: true }
				: {})
		},
		...(free ? { free: true } : {}),
		...(markup ? { markup } : {})
	});

	let quote = $state.raw<Quote | null>(null);
	let problem = $state('');
	let pricing = $state(true);
	let asked = 0;
	$effect(() => {
		// A text the buyer still has to type does not change the price.
		const body = JSON.stringify(command(answer.trim() || (prompt ? '?' : '')));
		const mine = ++asked;
		pricing = true;
		const ask = async () => {
			const res = await fetch(`/api/characters/${editor.id}/quote`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body
			}).catch(() => null);
			const answered = res
				? ((await res.json().catch(() => ({}))) as Quote & { message?: string })
				: null;
			if (mine !== asked) return;
			pricing = false;
			if (res?.ok && answered) {
				quote = answered;
				problem = '';
			} else problem = answered?.message ?? 'The price could not be worked out. Try again.';
		};
		const timer = setTimeout(() => void ask(), 120);
		return () => clearTimeout(timer);
	});

	const pool = $derived(editor.build?.pools.nuyen);
	const have = $derived(
		editor.career?.balances.nuyen ?? (pool ? Number((pool.available - pool.used).toFixed(2)) : 0)
	);
	const short = $derived(quote ? quote.cost - have : 0);
	// What keeps it off the wishlist too; being short of nuyen does not.
	const incomplete = $derived(
		problem ? problem : prompt && !answer.trim() ? 'Fill in the choice first' : undefined
	);
	const reason = $derived(
		incomplete ?? (!creating && !wishing && short > 0 ? `Needs ${nuyen(short)} more` : undefined)
	);
	const priced = $derived(!!quote && !pricing && !editor.busy);
	const ready = $derived(priced && !reason);
	let failed = $state(false);
	async function submit(wish = wishing) {
		if (!priced || (wish ? incomplete : reason)) return;
		const buy = command(answer.trim());
		failed = !(await onbuy(wish ? { ...buy, type: 'addWish' } : creating ? buy.item : buy));
	}
	const orderable = $derived(!!today && !creating && !wishing && kind !== 'lifestyle');
	let ordering = $state(false);
	async function order(arrives: string) {
		if (!ready) return;
		failed = !(await onbuy({ ...command(answer.trim()), type: 'order', arrives }));
	}
	const ratings = $derived(
		quote?.rating
			? Array.from(
					{ length: quote.rating.max - quote.rating.min + 1 },
					(_, i) => quote!.rating!.min + i
				)
			: []
	);
	const shownRating = $derived(rating ?? quote?.rating?.min ?? 1);
	const box = $derived(quote?.box ?? 1);
</script>

<form
	class="space-y-5"
	data-testid="buy-panel"
	onsubmit={(e) => {
		e.preventDefault();
		void submit();
	}}
>
	<div>
		<button type="button" class="text-sm text-muted-foreground hover:underline" onclick={onback}>
			← Back to the list
		</button>
		<h3 class="mt-2 text-lg font-semibold">{record.name}</h3>
		<p class="text-sm text-muted-foreground">
			{[record.category, record.stats, record.avail && `Avail ${record.avail}`]
				.filter(Boolean)
				.join(' · ')}
		</p>
		{#if record.effects}<p class="mt-2 text-sm">{record.effects}</p>{/if}
		{#if record.description}
			<p class="mt-2 text-sm whitespace-pre-line">{record.description}</p>
		{/if}
	</div>

	{#if prompt}<PromptField {prompt} bind:answer />{/if}

	{#if ratings.length > 8}
		<div class="flex items-center justify-between gap-2 text-sm">
			<span class="font-medium">Rating</span>
			<Stepper
				label="Rating"
				value={shownRating}
				min={quote?.rating?.min}
				max={quote?.rating?.max}
				onchange={(v: number) => (rating = v)}
			/>
		</div>
	{:else if ratings.length}
		<fieldset class="space-y-1.5 text-sm">
			<legend class="font-medium">Rating</legend>
			<div class="flex flex-wrap gap-1.5">
				{#each ratings as r (r)}
					<label
						class="grid size-10 cursor-pointer place-items-center rounded-md border font-semibold tabular-nums focus-within:ring-2 focus-within:ring-ring has-checked:border-primary has-checked:bg-primary has-checked:text-primary-foreground"
					>
						<input
							type="radio"
							class="sr-only"
							name="rating"
							value={r}
							checked={r === shownRating}
							onchange={() => (rating = r)}
						/>
						{r}
					</label>
				{/each}
			</div>
		</fieldset>
	{/if}

	{#if quote?.box}
		<label class="flex items-center justify-between gap-2 text-sm">
			<span>
				<span class="font-medium">Quantity</span>
				{#if box > 1}
					<span class="block text-xs text-muted-foreground">Sold in boxes of {box}</span>
				{/if}
			</span>
			<Input
				type="number"
				inputmode="numeric"
				class="w-24 text-right"
				min={box}
				max={10_000}
				step={box}
				required
				bind:value={() => (qty === undefined ? box : qty), (v) => (qty = v)}
			/>
		</label>
	{/if}

	{#if grades.length > 1}
		<label class="flex items-center justify-between gap-2 text-sm">
			<span class="font-medium">Grade</span>
			<Select bind:value={grade}>
				{#each grades as g (g)}<option value={g}>{g}</option>{/each}
			</Select>
		</label>
	{/if}

	{#if editor.sheet.purchase.blackMarketDiscount}
		<label class="flex items-center gap-2 text-sm">
			<input type="checkbox" bind:checked={options.discounted} /> Black market discount (10%)
		</label>
	{/if}
	{#if creating && editor.sheet.purchase.stolenAllowance}
		<label class="flex items-center gap-2 text-sm">
			<input type="checkbox" bind:checked={options.stolen} /> Pay from stolen gear
		</label>
	{/if}
	{#if !creating}
		<details class="text-sm" open={free || !!markup}>
			<summary class="cursor-pointer text-muted-foreground">Change the price</summary>
			<div class="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2" data-testid="purchase-options">
				<label class="flex items-center gap-2">
					<input type="checkbox" bind:checked={free} /> Free
				</label>
				<label class="flex items-center gap-2">
					Markup %
					<Input type="number" min={-99} max={9999} step={1} class="h-9 w-24" bind:value={markup} />
				</label>
			</div>
		</details>
	{/if}

	<div class="space-y-3 border-t pt-4">
		<dl class="grid grid-cols-2 gap-y-1 text-sm" aria-live="polite">
			<dt class="text-lg font-semibold">Total</dt>
			<dd
				class={['text-right text-lg font-semibold tabular-nums', pricing && 'opacity-60']}
				data-testid="buy-total"
			>
				{quote ? nuyen(quote.cost) : '…'}
			</dd>
			{#if quote?.essence}
				<dt class="text-muted-foreground">Essence</dt>
				<dd class="text-right tabular-nums">{Number(quote.essence.toFixed(2))}</dd>
			{/if}
			<dt class="text-muted-foreground">Nuyen after</dt>
			<dd class="text-right tabular-nums">{quote ? nuyen(have - quote.cost) : '…'}</dd>
		</dl>
		{#if problem || failed}
			<p class="text-sm text-destructive" role="alert">{problem || editor.error}</p>
		{:else if short > 0 && !wishing}
			<p class="text-sm text-destructive">
				{creating ? `This is ${nuyen(short)} over your nuyen.` : `You need ${nuyen(short)} more.`}
			</p>
		{/if}
		<Button type="submit" class="w-full" blocked={reason} disabled={!ready}>
			{creating || wishing ? 'Add' : 'Buy'}
			{record.name}{wishing ? ' to the wishlist' : ''}
		</Button>
		{#if !wishing}
			<Button
				variant="outline"
				class="w-full"
				blocked={incomplete}
				disabled={!priced}
				onclick={() => void submit(true)}
			>
				Add to the wishlist
			</Button>
		{/if}
	</div>
</form>
{#if orderable}
	<!-- Outside the form above, where Enter buys at once. -->
	<div class="mt-3 space-y-3">
		<Button
			variant="outline"
			class="w-full"
			aria-expanded={ordering}
			onclick={() => (ordering = !ordering)}
		>
			Order for delivery
		</Button>
		{#if ordering && quote}
			<OrderForm
				name={record.name}
				price={quote.list}
				avail={record.avail}
				pool={editor.sheet.skills.find((s) => s.name === 'Negotiation')?.pool}
				today={today!}
				blocked={reason}
				disabled={!priced}
				onorder={(arrives: string) => void order(arrives)}
			/>
		{/if}
	</div>
{/if}
