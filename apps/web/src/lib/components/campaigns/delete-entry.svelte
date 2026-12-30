<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- The button that deletes an event, note or session from the campaign's calendar. -->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { FormState } from '#lib/components/form-state.svelte.ts';
	import { Alert, Button, confirmFirst } from '#lib/components/ui/index.ts';

	let { id, kind, ondone }: { id: string; kind: 'event' | 'note' | 'session'; ondone: () => void } =
		$props();
	const sending = new FormState({ done: () => ondone() });
</script>

<form
	method="POST"
	action={kind === 'session' ? '?/deleteSession' : '?/delete'}
	class="space-y-4"
	use:enhance={sending.submit}
>
	{#if sending.problem}<Alert>{sending.problem}</Alert>{/if}
	<input type="hidden" name="id" value={id} />
	<Button
		type="submit"
		size="sm"
		variant="destructive"
		disabled={sending.busy}
		{...confirmFirst({
			title: `Delete this ${kind}?`,
			text: 'This cannot be undone.',
			action: `Delete ${kind}`
		})}
	>
		Delete {kind}
	</Button>
</form>
