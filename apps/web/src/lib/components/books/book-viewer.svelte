<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- The reader's own rulebook PDF, over whatever page they came from. In the root layout. -->
<script lang="ts">
	import { Dialog } from 'bits-ui';
	import { untrack } from 'svelte';
	import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import XIcon from '@lucide/svelte/icons/x';
	import ZoomInIcon from '@lucide/svelte/icons/zoom-in';
	import ZoomOutIcon from '@lucide/svelte/icons/zoom-out';
	import { library } from '#lib/books/library.svelte.ts';
	import { drawPage, openPdf, type OpenPdf } from '#lib/books/pdf.ts';
	import { BookError } from '#lib/books/sources.ts';
	import { Alert, Button, Input, type FieldEvent } from '#lib/components/ui/index.ts';
	import { panels } from '#lib/components/ui/open-panels.ts';

	/** A page fills the screen up to this width, and more when zoomed in. */
	const COMFORTABLE = 900;
	const ZOOMS = [1, 1.25, 1.5, 2, 3];

	const view = $derived(library.viewing);
	const file = $derived(view?.file);
	const offset = $derived(view?.book.offset ?? 0);

	let pdf = $state.raw<OpenPdf | null>(null);
	/** The page of the PDF, counted from 1. */
	let current = $state(1);
	let zoom = $state(0);
	let problem = $state('');
	let fixing = $state(false);
	let printed = $state('');
	let scroller = $state<HTMLElement>();
	let paper = $state<HTMLElement>();
	let room = $state(0);

	const total = $derived(pdf?.doc.numPages ?? 0);
	const clamp = (n: number) => Math.min(Math.max(n, 1), total || 1);
	const close = () => (library.viewing = null);

	// The phone's Back button closes the book rather than leaving the page under it.
	const open = $derived(view !== null);
	$effect(() => {
		if (open) return untrack(() => panels.opened(close));
	});

	function explain(e: unknown) {
		if (e instanceof BookError) return e.message;
		return (e as Error)?.name === 'PasswordException'
			? 'This PDF needs a password, so it cannot be shown here.'
			: 'This PDF could not be read.';
	}

	$effect(() => {
		if (!file) return;
		let opened: OpenPdf | undefined;
		let gone = false;
		problem = '';
		fixing = false;
		zoom = 0;
		void (async () => {
			try {
				opened = await openPdf(await file);
				if (gone) return opened.close();
				pdf = opened;
				current = untrack(() => clamp((view?.page ?? 1) + offset));
			} catch (e) {
				if (!gone) problem = explain(e);
			}
		})();
		return () => {
			gone = true;
			pdf = null;
			opened?.close();
		};
	});

	$effect(() => {
		if (!pdf || !paper || !room) return;
		const stop = new AbortController();
		const width = Math.min(room, COMFORTABLE) * ZOOMS[zoom];
		drawPage(paper, pdf.doc, current, width, stop.signal).catch((e: unknown) => {
			if (!stop.signal.aborted) problem = explain(e);
		});
		return () => stop.abort();
	});

	function go(n: number) {
		current = clamp(n);
		scroller?.scrollTo({ top: 0 });
	}
	function onkeydown(e: KeyboardEvent) {
		// Zoomed in, the arrows move the page sideways.
		if (e.target instanceof HTMLInputElement || zoom) return;
		if (e.key === 'ArrowLeft') go(current - 1);
		if (e.key === 'ArrowRight') go(current + 1);
	}
	async function fix(e: SubmitEvent) {
		e.preventDefault();
		const n = parseInt(printed, 10);
		if (!view || Number.isNaN(n)) return;
		const wanted = view.page;
		try {
			await library.save({ ...view.book, offset: current - n, corrected: true });
			fixing = false;
			go(wanted + offset);
		} catch {
			problem = 'That could not be saved in this browser.';
		}
	}
</script>

<Dialog.Root bind:open={() => open, (o) => void (o || close())}>
	<Dialog.Portal>
		<Dialog.Content
			class="fixed inset-0 z-[60] flex flex-col bg-background"
			data-testid="book-viewer"
			{onkeydown}
		>
			<header
				class="flex flex-wrap items-center gap-x-4 border-b px-2 py-1 sm:flex-nowrap sm:px-4 sm:py-2"
			>
				<div class="min-w-0 flex-1 px-2 sm:px-0">
					<Dialog.Title class="truncate font-semibold">{view?.book.name}</Dialog.Title>
					<Dialog.Description class="sr-only">Your PDF, {view?.book.fileName}</Dialog.Description>
				</div>
				{#if pdf}
					<div
						class="order-last flex w-full items-center justify-between gap-1 sm:order-none sm:w-auto"
					>
						<div class="flex items-center">
							<Button
								variant="ghost"
								size="icon"
								aria-label="Previous page"
								disabled={current <= 1}
								onclick={() => go(current - 1)}
							>
								<ChevronLeftIcon class="size-5" />
							</Button>
							<Input
								class="w-16 px-1 text-center"
								inputmode="numeric"
								aria-label="Page"
								value={String(current - offset)}
								onchange={(e: FieldEvent<HTMLInputElement>) => {
									const n = parseInt(e.currentTarget.value, 10);
									if (!Number.isNaN(n)) go(n + offset);
									e.currentTarget.value = String(current - offset);
								}}
							/>
							<Button
								variant="ghost"
								size="icon"
								aria-label="Next page"
								disabled={current >= total}
								onclick={() => go(current + 1)}
							>
								<ChevronRightIcon class="size-5" />
							</Button>
						</div>
						<div class="flex items-center">
							<Button
								variant="ghost"
								size="icon"
								aria-label="Zoom out"
								disabled={zoom === 0}
								onclick={() => zoom--}
							>
								<ZoomOutIcon class="size-5" />
							</Button>
							<Button
								variant="ghost"
								size="icon"
								aria-label="Zoom in"
								disabled={zoom === ZOOMS.length - 1}
								onclick={() => zoom++}
							>
								<ZoomInIcon class="size-5" />
							</Button>
						</div>
						<Button
							variant="ghost"
							class="px-2"
							aria-expanded={fixing}
							onclick={() => {
								fixing = !fixing;
								printed = '';
							}}
						>
							Wrong page?
						</Button>
					</div>
				{/if}
				<Dialog.Close class="rounded-md p-2 hover:bg-accent" aria-label="Close">
					<XIcon class="size-5" />
				</Dialog.Close>
			</header>
			{#if fixing}
				<form class="flex flex-wrap items-center gap-2 border-b px-4 py-2 text-sm" onsubmit={fix}>
					<label for="printed-page" class="flex-1 basis-48">
						Which page number is printed on the page you see?
					</label>
					<Input
						id="printed-page"
						class="w-20"
						inputmode="numeric"
						pattern="[0-9]+"
						required
						bind:value={printed}
					/>
					<Button type="submit">Save</Button>
				</form>
			{/if}
			<!-- The gutter keeps the width, and so the drawing, the same when the scrollbar appears. -->
			<div
				bind:this={scroller}
				bind:clientWidth={room}
				class="min-h-0 flex-1 [scrollbar-gutter:stable] overflow-auto bg-muted"
			>
				{#if problem}
					<div class="mx-auto max-w-md space-y-3 p-4">
						<Alert>{problem}</Alert>
						<div class="flex gap-2">
							<Button onclick={() => view && library.open(view.book.code, view.page)}>
								Try again
							</Button>
							<Button variant="outline" href="/books" onclick={close}>Rulebook PDFs</Button>
						</div>
					</div>
				{:else if !pdf}
					<p class="p-4 text-sm text-muted-foreground">Opening {view?.book.fileName}…</p>
				{/if}
				<div
					bind:this={paper}
					class="relative mx-auto w-fit bg-white"
					hidden={!pdf || !!problem}
					data-testid="book-page"
				></div>
			</div>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>

<style>
	/* What PDF.js's text layer needs, from its pdf_viewer.css: see-through text over the drawing. */
	:global(.pdf-text) {
		position: absolute;
		inset: 0;
		overflow: clip;
		line-height: 1;
		text-align: initial;
		text-size-adjust: none;
		transform-origin: 0 0;
		--min-font-size: 1;
		--text-scale-factor: calc(var(--total-scale-factor) * var(--min-font-size));
		--min-font-size-inv: calc(1 / var(--min-font-size));
		--scale-round-x: 1px;
		--scale-round-y: 1px;
	}
	:global(.pdf-text :is(span, br)) {
		color: transparent;
		position: absolute;
		white-space: pre;
		cursor: text;
		transform-origin: 0 0;
	}
	:global(.pdf-text > :not(.markedContent)),
	:global(.pdf-text .markedContent span:not(.markedContent)) {
		--font-height: 0;
		--scale-x: 1;
		--rotate: 0deg;
		font-size: calc(var(--text-scale-factor) * var(--font-height));
		transform: rotate(var(--rotate)) scaleX(var(--scale-x)) scale(var(--min-font-size-inv));
	}
	:global(.pdf-text .markedContent) {
		display: contents;
	}
</style>
