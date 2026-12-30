<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	Drugs: catalog drugs and custom drugs built from a foundation, blocks and enhancers. Taking a
	dose turns its effects on. Port of Chummer's Drugs tab and custom drug form (frmCreateCustomDrug).
-->
<script lang="ts">
	import { nuyen } from '#lib/rules/numbers.ts';
	import type { DrugStats } from '@chummer/engine';
	import { Button, Input, Select } from '#lib/components/ui/index.ts';
	import type { Editor, PickedRecord } from './editor.svelte.ts';
	import RecordPicker from './record-picker.svelte';
	import Stepper from './stepper.svelte';

	let {
		editor,
		campaignId = undefined
	}: {
		editor: Editor;
		/** The campaign whose calendar counts the doses. */
		campaignId?: string;
	} = $props();
	const doc = $derived(editor.doc);
	const sheet = $derived(editor.sheet);
	const career = $derived(doc.created);
	const options = $derived(editor.drugOptions);
	const send = (cmd: Parameters<Editor['send']>[0][number]) => void editor.send([cmd]);

	let grade = $state('Standard');
	let pickerOpen = $state(false);
	let building = $state(false);
	let customName = $state('');
	let foundation = $state('');
	let parts = $state<{ name: string; level: number }[]>([]);
	let partPick = $state('');

	const foundations = $derived(options.components.filter((c) => c.category === 'Foundation'));
	const extras = $derived(options.components.filter((c) => c.category !== 'Foundation'));
	const levelsOf = (name: string) => options.components.find((c) => c.name === name)?.levels ?? [];

	const purchase = () => ({
		...(editor.purchase.discounted && sheet.purchase.blackMarketDiscount
			? { discounted: true }
			: {}),
		...(!career && editor.purchase.stolen && sheet.purchase.stolenAllowance ? { stolen: true } : {})
	});

	function add(item: {
		name: string;
		sourceId?: string;
		components?: { name: string; level: number }[];
	}) {
		const cmd = { type: 'addItem' as const, kind: 'drug' as const, grade, ...item, ...purchase() };
		return editor.send([career ? { type: 'buy', item: cmd } : cmd]);
	}

	async function addCustom() {
		if (!foundation || !customName.trim()) return;
		const ok = await add({
			name: customName.trim(),
			components: [{ name: foundation, level: 0 }, ...parts]
		});
		if (ok) {
			building = false;
			customName = '';
			foundation = '';
			parts = [];
		}
	}

	const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
	const time = (s: number) =>
		s <= 0
			? 'Immediate'
			: s % 86400 === 0
				? `${s / 86400} d`
				: s % 3600 === 0
					? `${s / 3600} h`
					: s % 60 === 0
						? `${s / 60} min`
						: s % 3 === 0
							? `${s / 3} turns`
							: `${s} s`;
	const effects = (d: DrugStats) =>
		[
			...Object.entries(d.attributes).map(([k, v]) => `${k} ${signed(v)}`),
			...Object.entries(d.limits).map(([k, v]) => `${k} limit ${signed(v)}`),
			d.initiative ? `Initiative ${signed(d.initiative)}` : '',
			d.initiativeDice ? `Initiative dice ${signed(d.initiativeDice)}` : '',
			...d.qualities.map((q) => (q.rating > 1 ? `${q.name} ${q.rating}` : q.name)),
			d.crashDamage ? `Crash ${d.crashDamage}S` : ''
		].filter(Boolean);
	const duration = (d: DrugStats) =>
		d.durationDice
			? d.durationDice.replace(
					/\{(D\d*)\}\*(\d+)/,
					(_, dice: string, n: string) => `1${dice} × ${time(Number(n))}`
				)
			: d.duration
				? time(d.duration)
				: '';
</script>

<section class="space-y-3" data-testid="drugs" aria-labelledby="drugs-heading">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<h2 id="drugs-heading" class="text-sm font-semibold">
			Drugs <span class="font-normal text-muted-foreground">({sheet.drugs.length})</span>
		</h2>
		<div class="flex flex-wrap items-center gap-2">
			<Select aria-label="Drug grade" class="h-9" bind:value={grade}>
				{#each options.grades as g (g)}
					<option value={g}>{g}</option>
				{/each}
			</Select>
			<Button size="sm" variant="outline" onclick={() => (pickerOpen = true)}>
				{career ? 'Buy drug' : 'Add drug'}
			</Button>
			<Button size="sm" variant="outline" onclick={() => (building = !building)}>
				Build a drug
			</Button>
		</div>
	</div>

	{#if building}
		<div class="space-y-3 rounded-lg border p-3" data-testid="drug-builder">
			<div class="flex flex-wrap gap-2">
				<Input
					class="min-w-40 flex-1"
					aria-label="Drug name"
					placeholder="Drug name"
					bind:value={customName}
				/>
				<Select aria-label="Foundation" class="h-9 min-w-40" bind:value={foundation}>
					<option value="">Pick a foundation</option>
					{#each foundations as f (f.id)}
						<option value={f.name}>{f.name} ({f.cost}¥)</option>
					{/each}
				</Select>
			</div>
			{#if parts.length}
				<ul class="space-y-1 text-sm">
					{#each parts as p, i (i)}
						<li class="flex items-center gap-2">
							<span class="flex-1">{p.name}</span>
							{#if levelsOf(p.name).length > 1}
								<Stepper
									label="Level of {p.name}"
									value={p.level}
									min={Math.min(...levelsOf(p.name))}
									max={Math.max(...levelsOf(p.name))}
									onchange={(n: number) => (parts[i].level = n)}
								/>
							{/if}
							<Button
								size="sm"
								variant="ghost"
								aria-label="Remove {p.name}"
								onclick={() => (parts = parts.filter((_, j) => j !== i))}
							>
								✕
							</Button>
						</li>
					{/each}
				</ul>
			{/if}
			<div class="flex flex-wrap gap-2">
				<Select aria-label="Block or enhancer" class="h-9 min-w-40 flex-1" bind:value={partPick}>
					<option value="">Add block or enhancer</option>
					{#each extras as c (c.id)}
						<option value={c.name}>{c.name} · {c.category} ({c.cost}¥)</option>
					{/each}
				</Select>
				<Button
					size="sm"
					variant="outline"
					blocked={!partPick && 'Choose a block or enhancer first'}
					onclick={() => {
						parts = [...parts, { name: partPick, level: levelsOf(partPick)[0] ?? 0 }];
						partPick = '';
					}}
				>
					Add
				</Button>
			</div>
			<Button
				size="sm"
				blocked={!customName.trim()
					? 'Give the drug a name first'
					: !foundation && 'Choose a foundation first'}
				disabled={editor.busy}
				onclick={addCustom}
			>
				{career ? 'Buy the drug' : 'Create the drug'}
			</Button>
		</div>
	{/if}

	{#if sheet.drugs.length}
		{#if career && campaignId}
			<p class="text-xs text-muted-foreground">
				Doses count toward the Addiction test on the
				<a class="underline underline-offset-2" href="/campaigns/{campaignId}/calendar#addictions">
					campaign's calendar
				</a>.
			</p>
		{/if}
		<ul class="space-y-2">
			{#each sheet.drugs as d (d.id)}
				<li class="space-y-1 rounded-lg border p-3 text-sm" data-testid="drug-{d.name}">
					<div class="flex flex-wrap items-center gap-2">
						<p class="flex-1 font-medium">
							{d.name}
							<span class="text-xs text-muted-foreground">
								{[d.grade, ...(d.category === 'Drugs' ? [] : [d.category])].join(' · ')}
							</span>
						</p>
						{#if career}
							<Button
								size="sm"
								variant="outline"
								blocked={d.qty < 1 && 'No doses left'}
								onclick={() => send({ type: 'useDose', id: d.id })}
							>
								Take a dose
							</Button>
						{/if}
						<label class="flex items-center gap-1 text-xs">
							<input
								type="checkbox"
								checked={d.active}
								onchange={(e) =>
									send({ type: 'setDrugActive', id: d.id, active: e.currentTarget.checked })}
							/>
							In effect
						</label>
					</div>
					<div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
						<span class="flex items-center gap-2">
							Doses
							{#if career}
								<span class="tabular-nums" data-testid="drug-qty">{d.qty}</span>
							{:else}
								<Stepper
									label="Doses of {d.name}"
									value={d.qty}
									min={1}
									max={100}
									onchange={(n: number) =>
										send({ type: 'updateItem', kind: 'drug', id: d.id, qty: n })}
								/>
							{/if}
						</span>
						<span>{nuyen(d.cost)} a dose</span>
						<span>Avail {d.avail}</span>
						<span>Addiction {d.addictionRating}/{d.addictionThreshold}</span>
						<span>Speed {time(d.speed)}</span>
						{#if duration(d)}<span>Lasts {duration(d)}</span>{/if}
						{#if d.vectors}<span>{d.vectors.split(/,\s*/).join(', ')}</span>{/if}
					</div>
					{#if effects(d).length}
						<p class="text-xs" data-testid="drug-effects">{effects(d).join(' · ')}</p>
					{/if}
					{#if d.custom}
						<p class="text-xs text-muted-foreground">
							{d.components.map((c) => (c.level ? `${c.name} ${c.level}` : c.name)).join(', ')}
						</p>
					{/if}
					{#if !career}
						<Button
							size="sm"
							variant="ghost"
							onclick={() => send({ type: 'removeItem', kind: 'drug', id: d.id })}
						>
							Remove
						</Button>
					{/if}
				</li>
			{/each}
		</ul>
	{:else}
		<p class="text-sm text-muted-foreground">No drugs.</p>
	{/if}
</section>

<RecordPicker
	bind:open={pickerOpen}
	title="Drug"
	characterId={editor.id}
	kind="drug"
	onpick={(r: PickedRecord) => {
		pickerOpen = false;
		void add({ name: r.name, sourceId: r.id });
	}}
/>
