<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	Things a player adds by hand: sustained spells and complex forms, named limit modifiers and
	custom improvements. Port of Chummer's sustained objects list, limit modifier form and custom
	improvement form.
-->
<script lang="ts">
	import { CUSTOM_IMPROVEMENT_TYPES, LIMITS } from '@chummer/engine';
	import { Button, Input } from '#lib/components/ui/index.ts';
	import type { Editor } from './editor.svelte.ts';
	import Stepper from './stepper.svelte';

	let { editor }: { editor: Editor } = $props();
	const doc = $derived(editor.doc);
	const sheet = $derived(editor.sheet);
	const send = (cmd: Parameters<Editor['send']>[0][number]) => void editor.send([cmd]);

	const sustainable = $derived([
		...doc.spells.map((s) => ({ kind: 'Spell' as const, id: s.id, name: s.name })),
		...doc.complexForms.map((c) => ({ kind: 'ComplexForm' as const, id: c.id, name: c.name })),
		...doc.critterPowers.map((c) => ({ kind: 'CritterPower' as const, id: c.id, name: c.name }))
	]);
	let sustainPick = $state('');
	let sustainForce = $state(1);

	let limitName = $state('');
	let limitKind = $state<string>('Physical');
	let limitBonus = $state(1);
	let limitCondition = $state('');

	let impName = $state('');
	let impType = $state('Attribute');
	let impTarget = $state('');
	let impValue = $state(1);
</script>

<div class="space-y-8" data-testid="effects">
	{#if sustainable.length || doc.sustained.length}
		<section class="space-y-3" aria-labelledby="sustained-heading">
			<h2 id="sustained-heading" class="text-sm font-semibold">
				Sustaining
				{#if sheet.sustainingPenalty}
					<span class="ml-1 font-normal text-destructive" data-testid="sustaining-penalty">
						{sheet.sustainingPenalty} dice
					</span>
				{/if}
			</h2>
			<form
				class="flex flex-wrap items-end gap-2"
				onsubmit={(e) => {
					e.preventDefault();
					const it = sustainable.find((s) => s.id === sustainPick);
					if (!it) return;
					send({ type: 'sustain', kind: it.kind, objectId: it.id, force: sustainForce });
				}}
			>
				<select
					aria-label="Spell or form to sustain"
					class="h-9 min-w-40 flex-1 rounded-md border bg-background px-2"
					bind:value={sustainPick}
				>
					<option value="">Choose…</option>
					{#each sustainable as s (s.id)}<option value={s.id}>{s.name}</option>{/each}
				</select>
				<Stepper
					label="Force to sustain"
					value={sustainForce}
					min={1}
					max={30}
					onchange={(v: number) => (sustainForce = v)}
				/>
				<Button type="submit" variant="outline" disabled={!sustainPick || editor.busy}>
					Sustain
				</Button>
			</form>
			<ul class="divide-y text-sm" data-testid="sustained">
				{#each sheet.sustained as s (s.id)}
					<li class="flex flex-wrap items-center gap-3 py-2">
						<span class="min-w-0 flex-1 font-medium">{s.name}</span>
						<span class="flex items-center gap-1">
							<span class="text-muted-foreground">Force</span>
							<Stepper
								label="Force of {s.name}"
								value={s.force}
								min={1}
								max={30}
								onchange={(v: number) => send({ type: 'updateSustained', id: s.id, force: v })}
							/>
						</span>
						<span class="flex items-center gap-1">
							<span class="text-muted-foreground">Net hits</span>
							<Stepper
								label="Net hits of {s.name}"
								value={s.netHits}
								max={50}
								onchange={(v: number) => send({ type: 'updateSustained', id: s.id, netHits: v })}
							/>
						</span>
						{#if s.kind !== 'CritterPower'}
							<label class="flex items-center gap-1">
								<input
									type="checkbox"
									checked={s.self}
									onchange={(e) =>
										send({ type: 'updateSustained', id: s.id, self: e.currentTarget.checked })}
								/>
								By {doc.identity.alias || doc.identity.name || 'the character'}
							</label>
						{/if}
						<Button
							size="sm"
							variant="ghost"
							type="button"
							aria-label="Stop sustaining {s.name}"
							onclick={() => send({ type: 'dropSustained', id: s.id })}
						>
							Drop
						</Button>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	<section class="space-y-3" aria-labelledby="limits-heading">
		<h2 id="limits-heading" class="text-sm font-semibold">Limit modifiers</h2>
		<form
			class="flex flex-wrap items-end gap-2"
			onsubmit={(e) => {
				e.preventDefault();
				send({
					type: 'addLimitModifier',
					name: limitName,
					limit: limitKind,
					bonus: limitBonus,
					condition: limitCondition
				});
				limitName = '';
				limitCondition = '';
			}}
		>
			<Input
				bind:value={limitName}
				placeholder="Name, e.g. Formal wear"
				aria-label="Limit modifier name"
				class="min-w-32 flex-1"
			/>
			<select
				aria-label="Limit"
				class="h-9 rounded-md border bg-background px-2"
				bind:value={limitKind}
			>
				{#each LIMITS as l (l)}<option value={l}>{l}</option>{/each}
			</select>
			<Stepper
				label="Limit bonus"
				value={limitBonus}
				min={-20}
				max={20}
				onchange={(v: number) => (limitBonus = v)}
			/>
			<Input
				bind:value={limitCondition}
				placeholder="Condition"
				aria-label="Limit modifier condition"
				class="min-w-32 flex-1"
			/>
			<Button type="submit" variant="outline" disabled={!limitName.trim() || editor.busy}>
				Add modifier
			</Button>
		</form>
		<ul class="divide-y text-sm" data-testid="limit-modifiers">
			{#each sheet.limitModifiers as m (m.id)}
				<li class="flex flex-wrap items-center gap-3 py-2">
					<span class="min-w-0 flex-1">
						<span class="font-medium">{m.name}</span>
						<span class="text-muted-foreground">
							{m.limit ? `${m.limit} ` : ''}{m.bonus >= 0 ? '+' : ''}{m.bonus}{m.condition
								? ` · ${m.condition}`
								: ''}
						</span>
					</span>
					{#if m.custom}
						<Button
							size="sm"
							variant="ghost"
							type="button"
							aria-label="Remove limit modifier {m.name}"
							onclick={() => send({ type: 'removeLimitModifier', id: m.id })}
						>
							Remove
						</Button>
					{/if}
				</li>
			{:else}
				<li class="py-2 text-muted-foreground">None yet.</li>
			{/each}
		</ul>
	</section>

	<section class="space-y-3" aria-labelledby="custom-heading">
		<h2 id="custom-heading" class="text-sm font-semibold">Custom improvements</h2>
		<p class="text-sm text-muted-foreground">
			House rules and odd bonuses: any Chummer improvement type, e.g. Attribute BOD +1 or PhysicalCM
			+2.
		</p>
		<form
			class="flex flex-wrap items-end gap-2"
			onsubmit={(e) => {
				e.preventDefault();
				send({
					type: 'addCustomImprovement',
					improvement: {
						name: impName,
						type: impType,
						improvedName: impTarget,
						value: impValue,
						augmented: impType === 'Attribute' ? impValue : 0
					}
				});
				impName = '';
				impTarget = '';
			}}
		>
			<Input
				bind:value={impName}
				placeholder="Name"
				aria-label="Improvement name"
				class="min-w-32 flex-1"
			/>
			<select
				aria-label="Improvement type"
				class="h-9 max-w-56 rounded-md border bg-background px-2"
				bind:value={impType}
			>
				{#each CUSTOM_IMPROVEMENT_TYPES as t (t)}<option value={t}>{t}</option>{/each}
			</select>
			<Input
				bind:value={impTarget}
				placeholder="What, e.g. BOD"
				aria-label="Improved name"
				class="w-32"
			/>
			<Stepper
				label="Improvement value"
				value={impValue}
				min={-50}
				max={50}
				onchange={(v: number) => (impValue = v)}
			/>
			<Button type="submit" variant="outline" disabled={!impName.trim() || editor.busy}>
				Add improvement
			</Button>
		</form>
		<ul class="divide-y text-sm" data-testid="custom-improvements">
			{#each sheet.customImprovements as c (c.id)}
				<li class="flex flex-wrap items-center gap-3 py-2">
					<label class="flex min-w-0 flex-1 items-center gap-2">
						<input
							type="checkbox"
							checked={c.enabled}
							aria-label="Apply {c.name}"
							onchange={(e) =>
								send({
									type: 'updateCustomImprovement',
									id: c.id,
									improvement: { enabled: e.currentTarget.checked }
								})}
						/>
						<span class="font-medium">{c.name}</span>
						<span class="text-muted-foreground">
							{c.type}{c.improvedName ? ` ${c.improvedName}` : ''}
							{c.value >= 0 ? '+' : ''}{c.value}
						</span>
					</label>
					<Button
						size="sm"
						variant="ghost"
						type="button"
						aria-label="Remove improvement {c.name}"
						onclick={() => send({ type: 'removeCustomImprovement', id: c.id })}
					>
						Remove
					</Button>
				</li>
			{:else}
				<li class="py-2 text-muted-foreground">None yet.</li>
			{/each}
		</ul>
	</section>
</div>
