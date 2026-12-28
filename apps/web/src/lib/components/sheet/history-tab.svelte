<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- What was changed on the character, when and by whom, and the way back to an earlier version. -->
<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import type { ChangeGroup } from '#lib/rules/diff-characters.ts';
	import type { HistoryDetail, HistoryEntry, HistoryPage } from '#lib/rules/history.ts';
	import { Alert, Button, DisclosureRow, Sheet } from '#lib/components/ui/index.ts';

	let {
		characterId,
		version,
		inCampaign
	}: {
		characterId: string;
		/** The character's version, which changes whenever something is saved. */
		version: number;
		inCampaign: boolean;
	} = $props();

	const NOT_LOADED = 'The history could not be loaded. Check your connection and try again.';
	const url = $derived(`/api/characters/${characterId}/history`);
	let entries = $state.raw<HistoryEntry[]>([]);
	let current = $state<number>();
	let more = $state(false);
	let loading = $state(false);
	let problem = $state('');
	let done = $state('');
	let opened = $state<Record<number, boolean>>({});
	/** The version asked about, with what going back to it would change. */
	let restoring = $state.raw<HistoryEntry | null>(null);
	let busy = $state(false);
	let refused = $state('');

	async function get<T>(address: string): Promise<T> {
		const res = await fetch(address);
		if (!res.ok) throw new Error(String(res.status));
		return (await res.json()) as T;
	}

	/** The newest load; an answer to an earlier one is ignored. */
	let latest = 0;
	async function load(before?: number) {
		const mine = ++latest;
		loading = true;
		problem = '';
		try {
			const page = await get<HistoryPage>(before === undefined ? url : `${url}?before=${before}`);
			if (mine !== latest) return;
			entries = before === undefined ? page.entries : [...entries, ...page.entries];
			current = page.current;
			more = page.more;
		} catch {
			if (mine === latest) problem = NOT_LOADED;
		} finally {
			if (mine === latest) loading = false;
		}
	}
	$effect(() => {
		void version;
		void load();
	});

	const detail = (entry: HistoryEntry) => get<HistoryDetail>(`${url}/${entry.version}`);

	const day = (iso: string) =>
		new Date(iso).toLocaleDateString(undefined, {
			weekday: 'long',
			year: 'numeric',
			month: 'long',
			day: 'numeric'
		});
	const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { timeStyle: 'short' });
	const moment = (iso: string) =>
		new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
	const summary = (e: HistoryEntry) =>
		e.restoredFrom ? `Restored the version from ${moment(e.restoredFrom)}.` : e.summary;

	const days = $derived.by(() => {
		const out: { day: string; entries: HistoryEntry[] }[] = [];
		for (const e of entries) {
			const d = day(e.savedAt);
			if (out.at(-1)?.day === d) out.at(-1)!.entries.push(e);
			else out.push({ day: d, entries: [e] });
		}
		return out;
	});

	async function restore() {
		if (!restoring) return;
		const { savedAt, version: to } = restoring;
		busy = true;
		refused = '';
		done = '';
		try {
			const res = await fetch(`${url}/${to}`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ version: current })
			});
			if (!res.ok) {
				const body = (await res.json().catch(() => ({}))) as { message?: string };
				refused = body.message ?? 'The version could not be restored.';
				return;
			}
			restoring = null;
			opened = {};
			done = `Restored the version from ${moment(savedAt)}.`;
			await refreshAll();
		} catch {
			refused = 'The server could not be reached. Check your connection and try again.';
		} finally {
			busy = false;
		}
	}
</script>

{#snippet changeList(groups: ChangeGroup[], none: string)}
	{#each groups as g (g.title)}
		<div>
			<h4 class="text-xs font-medium text-muted-foreground">{g.title}</h4>
			<ul class="text-sm">
				{#each g.changes as change, i (i)}<li class="wrap-anywhere">{change}</li>{/each}
			</ul>
		</div>
	{:else}
		<p class="text-sm text-muted-foreground">{none}</p>
	{/each}
{/snippet}

<section class="space-y-4" aria-label="History" data-testid="history">
	<p class="text-sm text-muted-foreground">
		Every change to this character, newest first. Open one to see what it changed or to go back to
		how the character was right after it.
	</p>
	{#if done}<Alert variant="success">{done}</Alert>{/if}
	{#if problem}
		<Alert>{problem}</Alert>
		<Button variant="outline" type="button" onclick={() => void load()}>Try again</Button>
	{/if}
	{#each days as d (d.entries[0].version)}
		<div>
			<h3 class="border-b pb-1 text-sm font-semibold">{d.day}</h3>
			<ul class="divide-y">
				{#each d.entries as e (e.version)}
					<DisclosureRow
						title={summary(e)}
						subtitle={[
							time(e.savedAt),
							...(e.by ? [`by ${e.by}`] : []),
							...(e.version === current ? ['current version'] : [])
						].join(' · ')}
						bind:open={() => opened[e.version] ?? false, (o) => (opened[e.version] = o)}
					>
						{#await detail(e)}
							<p class="text-sm text-muted-foreground">Loading…</p>
						{:then found}
							{#if found.changes}
								{@render changeList(found.changes, 'Nothing on the character changed.')}
							{:else}
								<p class="text-sm text-muted-foreground">
									This is the oldest version kept, so there is nothing to compare it with.
								</p>
							{/if}
						{:catch}
							<Alert>{NOT_LOADED}</Alert>
						{/await}
						{#if e.version !== current}
							<Button
								size="sm"
								variant="outline"
								type="button"
								aria-haspopup="dialog"
								onclick={() => {
									refused = '';
									restoring = e;
								}}
							>
								Restore this version
							</Button>
						{/if}
					</DisclosureRow>
				{/each}
			</ul>
		</div>
	{:else}
		{#if !loading && !problem}
			<p class="text-sm text-muted-foreground">
				Nothing recorded yet. The history starts with the next change.
			</p>
		{/if}
	{/each}
	{#if loading}
		<p class="text-sm text-muted-foreground" role="status">Loading…</p>
	{:else if more}
		<Button variant="outline" type="button" onclick={() => void load(entries.at(-1)?.version)}>
			Show older changes
		</Button>
	{/if}
</section>

<Sheet
	open={!!restoring}
	onOpenChange={(o) => !o && (restoring = null)}
	title="Restore this version?"
>
	{#if restoring}
		<div class="space-y-4">
			<p class="text-sm">
				The character goes back to how it was on {moment(restoring.savedAt)}, after “{summary(
					restoring
				)}” The versions since then stay in the history, so you can come back.
			</p>
			{#if inCampaign}
				<p class="text-sm">
					Pay, lifestyle costs, finished training and karma or nuyen that the GM gave to everyone
					since then can be caught up on: the sheet asks to confirm them again.
				</p>
			{/if}
			<h3 class="font-semibold">What will change</h3>
			{#await detail(restoring)}
				<p class="text-sm text-muted-foreground">Loading…</p>
			{:then found}
				{@render changeList(found.restore, 'Nothing: the character is already like this.')}
			{:catch}
				<Alert>{NOT_LOADED}</Alert>
			{/await}
			{#if refused}<Alert>{refused}</Alert>{/if}
			<Button class="w-full" type="button" disabled={busy} onclick={() => void restore()}>
				{busy ? 'Restoring…' : 'Restore'}
			</Button>
		</div>
	{/if}
</Sheet>
