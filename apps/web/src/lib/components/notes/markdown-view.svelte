<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<script lang="ts">
	import { renderMarkdown } from './markdown.ts';

	let { text }: { text: string } = $props();
</script>

<div class="note-text wrap-anywhere" data-testid="note-text">
	<!-- renderMarkdown escapes any HTML in the note. -->
	<!-- eslint-disable-next-line svelte/no-at-html-tags -->
	{@html renderMarkdown(text)}
</div>

<style>
	.note-text {
		line-height: 1.6;
	}
	.note-text :global {
		> * + * {
			margin-top: 0.75rem;
		}
		h2,
		h3,
		h4,
		h5,
		h6 {
			font-weight: 700;
			line-height: 1.3;
		}
		* + h2,
		* + h3 {
			margin-top: 1.25rem;
		}
		h2 {
			font-size: 1.4em;
		}
		h3 {
			font-size: 1.2em;
		}
		ul,
		ol {
			padding-left: 1.5rem;
		}
		ul {
			list-style: disc;
		}
		ol {
			list-style: decimal;
		}
		a {
			color: var(--primary);
			text-decoration: underline;
			text-underline-offset: 2px;
		}
		blockquote {
			border-left: 3px solid var(--border);
			padding-left: 0.75rem;
			color: var(--muted-foreground);
		}
		code,
		pre {
			border-radius: 0.25rem;
			background: var(--muted);
			font-size: 0.9em;
		}
		code {
			padding: 0.1rem 0.25rem;
		}
		pre {
			overflow-x: auto;
			padding: 0.75rem;
		}
		pre code {
			padding: 0;
		}
		table {
			display: block;
			overflow-x: auto;
		}
		th,
		td {
			border: 1px solid var(--border);
			padding: 0.25rem 0.5rem;
			text-align: left;
		}
	}
</style>
