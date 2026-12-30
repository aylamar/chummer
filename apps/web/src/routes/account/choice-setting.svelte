<!-- A setting picked from a list, for the whole account. It is saved as soon as it changes. -->
<script lang="ts" generics="K extends keyof Choices">
	import { enhance } from '$app/forms';
	import { Select } from '#lib/components/ui/index.ts';
	import type { Choices } from '#lib/settings.ts';

	let {
		name,
		label,
		hint,
		value,
		options
	}: {
		name: K;
		label: string;
		hint: string;
		value: Choices[K];
		options: { value: Choices[K]; label: string }[];
	} = $props();
	let status = $state('');
</script>

<form
	method="POST"
	action="?/settings"
	class="space-y-2 py-4 first:pt-0 last:pb-0"
	use:enhance={() => {
		status = '';
		return async ({ result, update }) => {
			await update({ reset: false });
			status = result.type === 'success' ? 'Saved' : 'Not saved. Try again.';
		};
	}}
>
	<div>
		<div class="flex items-baseline justify-between gap-2">
			<label for="setting-{name}" class="font-semibold">{label}</label>
			<span class="text-xs text-muted-foreground" aria-live="polite">{status}</span>
		</div>
		<p id="hint-{name}" class="text-sm text-muted-foreground">{hint}</p>
	</div>
	<Select
		id="setting-{name}"
		{name}
		{value}
		class="w-full"
		aria-describedby="hint-{name}"
		onchange={(e: Event & { currentTarget: HTMLSelectElement }) =>
			e.currentTarget.form?.requestSubmit()}
	>
		{#each options as o (o.value)}<option value={o.value}>{o.label}</option>{/each}
	</Select>
</form>
