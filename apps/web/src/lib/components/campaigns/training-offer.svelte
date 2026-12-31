<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	Asks what to do with an advancement picked in the career editor while the character's campaign has
	training time: start training for it, or buy it at once.
-->
<script lang="ts">
	import { onDestroy } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { Alert, Button, Sheet } from '#lib/components/ui/index.ts';
	import type { TrainingCommand } from '#lib/rules/training.ts';
	import type { CharacterTime, TrainingQuote } from '#lib/server/campaign-time.ts';
	import type { Editor } from '../build/editor.svelte.ts';

	let { editor, time }: { editor: Editor; time: CharacterTime | null } = $props();
	let command = $state.raw<TrainingCommand | null>(null);
	let quote = $state.raw<TrainingQuote | null>(null);
	let open = $state(false);
	let busy = $state(false);
	let problem = $state('');
	let instructor = $state(false);
	let answer: ((done: boolean) => void) | null = null;
	const free = $derived(quote ? quote.balance - quote.setAside : 0);

	function close(done: boolean) {
		open = false;
		answer?.(done);
		answer = null;
	}
	async function ask(start: boolean): Promise<TrainingQuote | undefined> {
		busy = true;
		problem = '';
		try {
			const res = await fetch(`/api/characters/${editor.id}/training`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ command, start, instructor })
			});
			const body = (await res.json()) as TrainingQuote & { message?: string };
			if (res.ok) return body;
			problem = body.message ?? 'That did not work.';
		} catch {
			problem = 'The server could not be reached. Check your connection and try again.';
		} finally {
			busy = false;
		}
	}
	async function price() {
		const asked = [command, instructor];
		const q = await ask(false);
		if (command === asked[0] && instructor === asked[1]) quote = q ?? quote;
	}
	function offer(cmd: TrainingCommand): Promise<boolean> {
		answer?.(false);
		command = cmd;
		quote = null;
		instructor = false;
		open = true;
		void price();
		return new Promise((resolve) => (answer = resolve));
	}
	$effect(() => {
		editor.trainer = time?.waiting && time.mode !== 'off' ? offer : null;
	});
	onDestroy(() => {
		editor.trainer = null;
		answer?.(false);
	});

	async function train() {
		if (!(await ask(true))) return;
		close(true);
		await refreshAll();
	}
	async function buy() {
		busy = true;
		const done = await editor.buy([command!]);
		busy = false;
		if (done) close(true);
		else problem = editor.error;
	}
</script>

<Sheet
	bind:open
	title={quote ? `Train for ${quote.name}` : 'Training'}
	onOpenChange={(o) => {
		if (!o) close(false);
	}}
>
	<div class="space-y-4 text-sm" data-testid="training-offer">
		{#if problem}<Alert>{problem}</Alert>{/if}
		{#if quote}
			<dl class="space-y-1">
				<div class="flex justify-between gap-4">
					<dt>Time</dt>
					<dd class="font-medium">
						{#if quote.test === 'learn'}
							12 days ÷ hits on the learning test
						{:else if quote.test === 'initiate'}
							1 month for each roll of the test
						{:else if quote.days === null}
							The GM decides
						{:else}
							{quote.days} {quote.days === 1 ? 'day' : 'days'}
						{/if}
					</dd>
				</div>
				<div class="flex justify-between gap-4">
					<dt>Karma</dt>
					<dd class="font-medium">{quote.karma}</dd>
				</div>
				<div class="flex justify-between gap-4">
					<dt>Karma left</dt>
					<dd class="font-medium">
						{quote.balance}{quote.setAside ? `, ${quote.setAside} of it set aside` : ''}
					</dd>
				</div>
			</dl>
			{#if quote.teachable}
				<label class="flex items-center gap-2">
					<input type="checkbox" bind:checked={instructor} onchange={() => void price()} />
					An instructor teaches it, which takes a quarter off the time
				</label>
			{/if}
			{#if quote.test}
				<p class="text-muted-foreground">
					Enter how the test went under Training once it has started.
				</p>
			{/if}
			{#if quote.limit}<Alert variant="info">{quote.limit}</Alert>{/if}
			<p class="text-muted-foreground">
				The karma is set aside now and spent when the training is done.
				{#if quote.karma > free}
					You do not have all of it yet. You can start, and earn the rest while you train.
				{/if}
			</p>
			<div class="flex flex-wrap gap-2">
				<Button
					type="button"
					blocked={!!quote.limit && !time?.manages && quote.limit}
					disabled={busy}
					onclick={() => void train()}
				>
					Start training
				</Button>
				<Button
					variant="outline"
					type="button"
					blocked={quote.karma > free && `Needs ${quote.karma - free} more karma`}
					disabled={busy}
					onclick={() => void buy()}
				>
					Buy now without training
				</Button>
			</div>
		{:else if !problem}
			<p class="text-muted-foreground">Working out what it takes…</p>
		{/if}
	</div>
</Sheet>
