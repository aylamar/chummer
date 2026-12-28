<!--
	The karma and nuyen logs: what was gained and spent, with the balance after each entry. Ports the
	Karma and Nuyen lists of CharacterCareer.cs and the CreateExpense form. Two tables, side by side
	on wide screens and stacked on phones.
-->
<script lang="ts">
	import { formatNumber } from '#lib/rules/numbers.ts';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import UndoIcon from '@lucide/svelte/icons/undo-2';
	import {
		earned,
		expenseLog,
		isManualExpense,
		nextExpenseDate,
		type ExpenseRow
	} from '@chummer/engine';
	import { Button, Input, Sheet } from '#lib/components/ui/index.ts';
	import type { Editor } from '../build/editor.svelte.ts';
	import BalanceChart from './balance-chart.svelte';

	type Kind = 'Karma' | 'Nuyen';
	let { editor }: { editor: Editor } = $props();
	const KINDS: Kind[] = ['Karma', 'Nuyen'];
	const logs = $derived(
		KINDS.map((k) => {
			const rows = expenseLog(editor.doc, k);
			return {
				kind: k,
				rows,
				free: rows.filter((r) => r.amount === 0).length,
				left: rows.at(-1)?.balance ?? 0,
				earned: earned(editor.doc, k)
			};
		})
	);
	const showFree = $state({ Karma: false, Nuyen: false });

	const format = (k: Kind, n: number) => formatNumber(n) + (k === 'Nuyen' ? '¥' : '');
	const signed = (k: Kind, n: number) => (n > 0 ? '+' : '') + format(k, n);
	const when = (date: string) => {
		const d = new Date(date);
		return Number.isNaN(d.getTime())
			? 'No date'
			: d.toLocaleDateString(undefined, { dateStyle: 'medium' });
	};
	const pad = (n: number) => String(n).padStart(2, '0');
	const dayOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

	// The form for a new entry, or for changing the entry `row`.
	let form = $state<{ kind: Kind; spent: boolean; row?: ExpenseRow } | null>(null);
	let amount = $state<string | number | null>('');
	let reason = $state('');
	let date = $state('');
	let refund = $state(false);
	let startDate = $state('');
	const amountLocked = $derived(!!form?.row && !isManualExpense(form.row));
	const title = $derived(
		!form
			? ''
			: form.row
				? `Edit ${form.kind.toLowerCase()} entry`
				: `${form.kind} ${form.spent ? 'spent' : 'gained'}`
	);

	function open(k: Kind, spent: boolean, row?: ExpenseRow) {
		const d = new Date(row ? row.date : nextExpenseDate(editor.doc, new Date().toISOString()));
		startDate = date = Number.isNaN(d.getTime()) ? '' : dayOf(d);
		amount = row ? Math.abs(row.amount) : '';
		reason = row ? row.reason : '';
		refund = row?.refund ?? false;
		form = { kind: k, spent, row };
	}

	/** The chosen day at the time the entry had, or undefined when the day is unchanged. */
	function newDate(row?: ExpenseRow): string | undefined {
		if (date === startDate) return undefined;
		const at = row ? new Date(row.date) : new Date();
		return Number.isNaN(at.getTime())
			? date
			: `${date}T${pad(at.getHours())}:${pad(at.getMinutes())}:${pad(at.getSeconds())}`;
	}

	async function save() {
		if (!form) return;
		const n = (form.spent ? -1 : 1) * Math.abs(Number(amount));
		const { row, kind: k } = form;
		const ok = await editor.send([
			row
				? {
						type: 'editExpense',
						index: row.index,
						reason,
						date: newDate(row),
						...(amountLocked ? {} : { amount: n })
					}
				: { type: 'addExpense', kind: k, amount: n, reason, date: newDate(), refund }
		]);
		if (ok) form = null;
	}
</script>

<div class="space-y-4">
	<div class="grid gap-8 lg:grid-cols-2">
		{#each logs as log (log.kind)}
			{@const k = log.kind}
			{@const name = k.toLowerCase()}
			{@const rows = log.rows.filter((r) => r.amount !== 0 || showFree[k]).reverse()}
			<section
				id="{name}-log"
				class="min-w-0 scroll-mt-28 space-y-3"
				aria-label="{k} log"
				data-testid="{name}-log"
			>
				<div class="flex flex-wrap items-end justify-between gap-2">
					<div>
						<h3 class="font-semibold">{k} log</h3>
						<p class="text-sm text-muted-foreground">
							{format(k, log.left)} left, {format(k, log.earned)} earned in total
						</p>
					</div>
					<div class="flex gap-2">
						<Button size="sm" onclick={() => open(k, false)}>{k} gained</Button>
						<Button size="sm" variant="outline" onclick={() => open(k, true)}>{k} spent</Button>
					</div>
				</div>
				<BalanceChart
					rows={log.rows.filter((r) => r.amount !== 0)}
					label="{k} balance"
					format={(n: number) => format(k, n)}
					{when}
				/>
				{#if log.free}
					<label class="flex items-center gap-2 text-sm">
						<input type="checkbox" bind:checked={showFree[k]} />
						Show free entries ({log.free})
					</label>
				{/if}
				<table class="w-full text-sm">
					<thead class="border-b text-left text-xs text-muted-foreground">
						<tr>
							<th class="hidden py-1.5 pr-2 font-medium sm:table-cell">Date</th>
							<th class="py-1.5 pr-2 font-medium">Reason</th>
							<th class="py-1.5 pr-2 text-right font-medium">Amount</th>
							<th class="py-1.5 pr-2 text-right font-medium">Left</th>
							<th class="py-1.5"><span class="sr-only">Actions</span></th>
						</tr>
					</thead>
					<tbody class="divide-y border-b">
						{#each rows as e (e.index)}
							{@const what = e.reason || (e.amount > 0 ? 'Gain' : 'Spend')}
							<tr>
								<td
									class="hidden py-1.5 pr-2 text-xs whitespace-nowrap text-muted-foreground sm:table-cell"
								>
									{when(e.date)}
								</td>
								<td class="py-1.5 pr-2 [overflow-wrap:anywhere]">
									{what}{e.refund ? ' (Refund)' : ''}
									<!-- Phones have no room for a date column. -->
									<span class="block text-xs text-muted-foreground sm:hidden">{when(e.date)}</span>
								</td>
								<td
									class={[
										'py-1.5 pr-2 text-right font-medium whitespace-nowrap tabular-nums',
										e.amount < 0 && 'text-destructive',
										e.amount > 0 && 'text-success'
									]}
								>
									{signed(k, e.amount)}
								</td>
								<td
									class="py-1.5 pr-2 text-right whitespace-nowrap text-muted-foreground tabular-nums"
								>
									{format(k, e.balance)}
								</td>
								<td class="py-1.5 text-right whitespace-nowrap">
									{#if e.undo}
										<Button
											size="icon"
											variant="ghost"
											class="size-8"
											title="Undo"
											aria-label="Undo {what}"
											disabled={editor.busy}
											onclick={() => void editor.send([{ type: 'undoExpense', index: e.index }])}
										>
											<UndoIcon class="size-4" />
										</Button>
									{/if}
									<Button
										size="icon"
										variant="ghost"
										class="size-8"
										title="Edit"
										aria-label="Edit {what}"
										disabled={editor.busy}
										onclick={() => open(k, e.amount < 0, e)}
									>
										<PencilIcon class="size-4" />
									</Button>
								</td>
							</tr>
						{:else}
							<tr><td colspan="5" class="py-2 text-muted-foreground">No entries yet.</td></tr>
						{/each}
					</tbody>
				</table>
			</section>
		{/each}
	</div>
</div>

<Sheet open={!!form} onOpenChange={(o) => !o && (form = null)} {title}>
	{#if form}
		<form
			class="space-y-4"
			onsubmit={(e) => {
				e.preventDefault();
				void save();
			}}
		>
			<label class="block space-y-1 text-sm font-medium">
				<span>Amount</span>
				<Input
					bind:value={amount}
					type="number"
					inputmode={form.kind === 'Karma' ? 'numeric' : 'decimal'}
					min={amountLocked ? undefined : form.kind === 'Karma' ? 1 : 0.01}
					step={form.kind === 'Karma' ? 1 : 0.01}
					required
					disabled={amountLocked}
				/>
			</label>
			{#if amountLocked}
				<p class="text-xs text-muted-foreground">
					Only entries added by hand can change their amount.
				</p>
			{/if}
			<label class="block space-y-1 text-sm font-medium">
				<span>Reason</span>
				<Input
					bind:value={reason}
					maxlength={500}
					placeholder={form.spent ? 'What it went on' : 'Mission reward'}
				/>
			</label>
			<label class="block space-y-1 text-sm font-medium">
				<span>Date</span>
				<Input
					bind:value={date}
					type="date"
					min="0001-01-01"
					max="9999-12-31"
					required={!!startDate}
				/>
			</label>
			{#if !form.row && !form.spent}
				<label class="flex items-center gap-2 text-sm">
					<input type="checkbox" bind:checked={refund} />
					Refund, so it does not count as earned
				</label>
			{/if}
			{#if editor.error}<p class="text-sm text-destructive" role="alert">{editor.error}</p>{/if}
			<Button type="submit" class="w-full" disabled={editor.busy}>
				{form.row ? 'Save entry' : 'Add entry'}
			</Button>
		</form>
	{/if}
</Sheet>
