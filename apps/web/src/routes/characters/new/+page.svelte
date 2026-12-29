<script lang="ts">
	import { Alert, Button, Card, Input, Select } from '#lib/components/ui/index.ts';
	import { BUILD_METHOD_HINTS, buildMethodLabel } from '#lib/build-methods.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const defaultRuleset = () => (data.rulesets.find((r) => r.isDefault) ?? data.rulesets[0])?.id;
	let rulesetId = $state(defaultRuleset());
	/** Follows the ruleset until the player picks another. */
	let buildMethod = $derived(
		data.rulesets.find((r) => r.id === rulesetId)?.buildMethod ?? data.buildMethods[0]
	);
</script>

<svelte:head><title>New character · Chummer Web</title></svelte:head>

<div class="mx-auto max-w-lg space-y-6">
	<h1 class="text-2xl font-semibold">New character</h1>
	<Card>
		<form method="POST" class="space-y-4">
			<label class="block space-y-1.5 text-sm font-medium">
				<span>Name</span>
				<Input name="name" placeholder="New runner" />
			</label>
			<label class="block space-y-1.5 text-sm font-medium">
				<span>Ruleset</span>
				<Select name="rulesetId" class="w-full" bind:value={rulesetId}>
					{#each data.rulesets as r (r.id)}<option value={r.id}>{r.name}</option>{/each}
				</Select>
			</label>
			<fieldset class="space-y-2">
				<legend class="text-sm font-medium">Build method</legend>
				{#each data.buildMethods as m (m)}
					<label class="flex items-start gap-2 py-1 text-sm">
						<input
							type="radio"
							name="buildMethod"
							value={m}
							class="mt-1"
							aria-labelledby="method-{m}-name"
							aria-describedby={BUILD_METHOD_HINTS[m] ? `method-${m}` : undefined}
							bind:group={buildMethod}
						/>
						<span>
							<span id="method-{m}-name" class="block font-medium">{buildMethodLabel(m)}</span>
							{#if BUILD_METHOD_HINTS[m]}
								<span id="method-{m}" class="block text-xs text-muted-foreground">
									{BUILD_METHOD_HINTS[m]}
								</span>
							{/if}
						</span>
					</label>
				{/each}
			</fieldset>
			{#if form?.message}<Alert>{form.message}</Alert>{/if}
			{#if !data.rulesets.length}
				<Alert>An admin needs to set up a ruleset before characters can be built.</Alert>
			{/if}
			<Button
				type="submit"
				blocked={!data.rulesets.length && 'An admin needs to set up a ruleset first'}
			>
				Start building
			</Button>
		</form>
	</Card>
</div>
