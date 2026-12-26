<!-- Says what the latest change did and offers to undo it, above the phone's tab bar. -->
<script lang="ts">
	let {
		editor
	}: {
		/** An Editor, or the sheet's actions. */
		editor: {
			notice: { text: string; undo: boolean } | null;
			undo: () => Promise<unknown>;
		};
	} = $props();
	/** How long a notice stays, unless it is pointed at or focused. */
	const SHOWN_MS = 10_000;
	let held = $state(false);

	$effect(() => {
		const notice = editor.notice;
		if (!notice || held) return;
		const timer = setTimeout(() => {
			if (editor.notice === notice) editor.notice = null;
		}, SHOWN_MS);
		return () => clearTimeout(timer);
	});
	$effect(() => {
		if (!editor.notice) held = false;
	});
</script>

{#if editor.notice}
	<div
		class="pointer-events-none fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 flex justify-center px-4 md:bottom-6"
	>
		<div
			class="pointer-events-auto flex max-w-full items-center gap-2 rounded-md bg-foreground py-1 pr-1 pl-4 text-sm text-background shadow-lg"
			role="group"
			aria-label="Latest change"
			onpointerenter={() => (held = true)}
			onpointerleave={() => (held = false)}
			onfocusin={() => (held = true)}
			onfocusout={() => (held = false)}
		>
			<p role="status" class="min-w-0 py-2 pr-2">{editor.notice.text}</p>
			{#if editor.notice.undo}
				<button
					type="button"
					class="min-h-10 shrink-0 rounded-md px-3 font-semibold underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-background"
					onclick={() => void editor.undo()}
				>
					Undo
				</button>
			{/if}
		</div>
	</div>
{/if}
