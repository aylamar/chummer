<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	The gameplay option a character is built with, and its house rules: single settings changed
	from that option. Stands in for Chummer's EditCharacterSettings form.
-->
<script lang="ts">
	import { HOUSE_RULES, houseRuleValue, type Command, type HouseRule } from '@chummer/engine';
	import { Button } from '#lib/components/ui/index.ts';
	import type { Editor } from './editor.svelte.ts';

	let { editor }: { editor: Editor } = $props();
	const save = (cmd: Command) => void editor.send([cmd]);
	const changed = $derived(editor.doc.houseRules ?? {});
	const count = $derived(Object.keys(changed).length);
	const options = $derived(
		editor.gameplayOptions.filter((o) => !o.buildMethod || o.buildMethod === editor.doc.buildMethod)
	);
	const rules = $derived([
		...HOUSE_RULES,
		...Object.keys(editor.settings?.karma.foci ?? {}).map((name): HouseRule => ({
			key: `karma.foci.${name}`,
			label: name,
			group: 'Focus bonding',
			kind: 'number'
		}))
	]);
	const groups = $derived([...new Set(rules.map((r) => r.group))]);
	const value = (key: string) =>
		editor.settings ? houseRuleValue(editor.settings, key) : undefined;
	const id = (key: string) => `rule-${key.replace(/[^a-z0-9]/gi, '-')}`;

	function setNumber(rule: HouseRule, raw: string) {
		const v = Number(raw);
		if (raw.trim() === '' || !Number.isFinite(v)) return;
		save({ type: 'setHouseRule', key: rule.key, value: v });
	}
</script>

<section class="space-y-3" data-testid="house-rules" aria-labelledby="house-rules-heading">
	<h2 id="house-rules-heading" class="text-sm font-semibold">Gameplay option and house rules</h2>
	{#if !editor.doc.created && options.length}
		<div class="flex items-center justify-between gap-2">
			<label for="gameplay-option" class="text-sm">Gameplay option</label>
			<select
				id="gameplay-option"
				class="h-10 max-w-56 rounded-md border bg-background px-2 text-sm"
				value={options.find((o) => o.id === editor.doc.settings || o.name === editor.settings?.name)
					?.id ?? ''}
				onchange={(e) => save({ type: 'setGameplayOption', settings: e.currentTarget.value })}
			>
				{#each options as o (o.id)}<option value={o.id}>{o.name}</option>{/each}
			</select>
		</div>
	{:else if editor.settings}
		<p class="text-sm text-muted-foreground">Gameplay option: {editor.settings.name}</p>
	{/if}
	<details class="rounded-lg border">
		<summary class="cursor-pointer px-3 py-2 text-sm font-medium">
			House rules{count ? ` (${count} changed)` : ''}
		</summary>
		<div class="space-y-4 border-t p-3">
			<p class="text-xs text-muted-foreground">
				Changes apply to this character only. Karma already spent in play is not refunded.
			</p>
			{#each groups as group (group)}
				<fieldset class="space-y-2">
					<legend class="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
						{group}
					</legend>
					{#each rules.filter((r) => r.group === group) as rule (rule.key)}
						{@const v = value(rule.key)}
						<div class="flex items-center justify-between gap-2 text-sm">
							<label for={id(rule.key)} class:font-medium={rule.key in changed}>{rule.label}</label>
							<div class="flex items-center gap-1">
								{#if rule.key in changed}
									<Button
										size="sm"
										variant="ghost"
										type="button"
										aria-label="Reset {rule.label}"
										onclick={() => save({ type: 'setHouseRule', key: rule.key, value: null })}
									>
										Reset
									</Button>
								{/if}
								{#if rule.kind === 'boolean'}
									<input
										id={id(rule.key)}
										type="checkbox"
										class="size-5"
										checked={v === true}
										onchange={(e) =>
											save({ type: 'setHouseRule', key: rule.key, value: e.currentTarget.checked })}
									/>
								{:else if rule.kind === 'number'}
									<input
										id={id(rule.key)}
										type="number"
										class="h-9 w-24 rounded-md border bg-background px-2 text-right"
										value={v ?? ''}
										onchange={(e) => setNumber(rule, e.currentTarget.value)}
									/>
								{:else}
									<input
										id={id(rule.key)}
										class="h-9 w-48 rounded-md border bg-background px-2"
										value={v ?? ''}
										onchange={(e) =>
											save({ type: 'setHouseRule', key: rule.key, value: e.currentTarget.value })}
									/>
								{/if}
							</div>
						</div>
					{/each}
				</fieldset>
			{/each}
			{#if count}
				<Button
					size="sm"
					variant="outline"
					type="button"
					onclick={() => save({ type: 'clearHouseRules' })}
				>
					Reset all house rules
				</Button>
			{/if}
		</div>
	</details>
</section>
