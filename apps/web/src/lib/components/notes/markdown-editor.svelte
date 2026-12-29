<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- A box to write Markdown in, with buttons for those who do not know it by heart. -->
<script lang="ts">
	import type { EditorView } from '@codemirror/view';
	import BoldIcon from '@lucide/svelte/icons/bold';
	import HeadingIcon from '@lucide/svelte/icons/heading';
	import ItalicIcon from '@lucide/svelte/icons/italic';
	import LinkIcon from '@lucide/svelte/icons/link';
	import ListIcon from '@lucide/svelte/icons/list';
	import NumbersIcon from '@lucide/svelte/icons/list-ordered';
	import StrikeIcon from '@lucide/svelte/icons/strikethrough';
	import QuoteIcon from '@lucide/svelte/icons/text-quote';
	import { untrack } from 'svelte';
	import { Textarea, type FieldEvent } from '#lib/components/ui/index.ts';
	import type { CommandName } from './codemirror.ts';
	import type { NoteSession } from './note-session.svelte.ts';

	let { note, label, onsave }: { note: NoteSession; label: string; onsave: () => void } = $props();

	const loading = import('./codemirror.ts');
	let editor = $state.raw<{ view: EditorView; module: typeof import('./codemirror.ts') }>();

	const BUTTONS: [CommandName, string, typeof BoldIcon][] = [
		['heading', 'Heading', HeadingIcon],
		['bold', 'Bold', BoldIcon],
		['italic', 'Italic', ItalicIcon],
		['strike', 'Strikethrough', StrikeIcon],
		['bullets', 'Bulleted list', ListIcon],
		['numbers', 'Numbered list', NumbersIcon],
		['quote', 'Quote', QuoteIcon],
		['link', 'Link', LinkIcon]
	];

	const mount = (module: typeof import('./codemirror.ts')) => (parent: HTMLElement) =>
		untrack(() => {
			const view = module.createEditor({
				parent,
				note,
				label,
				onsave: () => onsave()
			});
			editor = { view, module };
			return () => {
				view.destroy();
				editor = undefined;
			};
		});
</script>

{#await loading}
	<p class="p-3 text-sm text-muted-foreground">Opening the editor…</p>
{:then module}
	<div class="rounded-md border border-input bg-background focus-within:border-ring">
		<div
			class="sticky top-[3.625rem] z-10 flex flex-wrap rounded-t-md border-b bg-background in-[[role=dialog]]:-top-4"
			role="toolbar"
			aria-label="Formatting"
		>
			{#each BUTTONS as [name, title, Icon] (name)}
				<button
					type="button"
					class="grid size-10 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground"
					aria-label={title}
					{title}
					onmousedown={(e) => e.preventDefault()}
					onclick={() => {
						if (!editor) return;
						editor.module.commands[name](editor.view);
						editor.view.focus();
					}}
				>
					<Icon class="size-4" aria-hidden="true" />
				</button>
			{/each}
		</div>
		<div class="text-base" {@attach mount(module)}></div>
	</div>
{:catch}
	<Textarea
		class="field-sizing-content min-h-64"
		aria-label={label}
		value={note.body}
		oninput={(e: FieldEvent<HTMLTextAreaElement>) => note.rewrite(e.currentTarget.value)}
	/>
{/await}
