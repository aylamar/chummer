<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Inside a tracker's form: the last tap was not saved, with a button that sends it again. -->
<script lang="ts">
	let { value }: { value: number | null } = $props();
</script>

{#if value !== null}
	<p class="w-full pt-1 text-sm text-destructive" role="alert">
		Not saved.
		<button
			type="submit"
			name="value"
			{value}
			class="min-h-9 font-semibold underline underline-offset-4"
		>
			Try again
		</button>
	</p>
{/if}
