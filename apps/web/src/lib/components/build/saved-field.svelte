<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	A text field saved when it loses focus. The answer to an earlier save replaces the whole
	document, often while the next field is being typed in: only a new saved text may change what
	the field shows, so that answer does not wipe the typing.
-->
<script lang="ts">
	import { Input } from '#lib/components/ui/index.ts';

	let {
		value,
		onsave,
		id = undefined,
		multiline = false,
		maxlength = undefined
	}: {
		value: string;
		onsave: (value: string) => void;
		id?: string;
		multiline?: boolean;
		maxlength?: number;
	} = $props();
	// A derived text only counts as changed when the text itself differs.
	const saved = $derived(value);
	const save = (e: Event) => {
		const text = (e.currentTarget as HTMLInputElement | HTMLTextAreaElement).value;
		if (text !== saved) onsave(text);
	};
</script>

{#if multiline}
	<textarea
		{id}
		class="field-sizing-content min-h-20 w-full rounded-md border bg-background px-3 py-2 text-base md:text-sm"
		value={saved}
		{maxlength}
		onchange={save}></textarea>
{:else}
	<Input {id} value={saved} {maxlength} onchange={save} />
{/if}
