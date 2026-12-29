<!--
	Responsive shell: a top bar with inline navigation on tablets and desktops,
	and a fixed bottom tab bar on phones.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import AccountIcon from '@lucide/svelte/icons/circle-user';
	import { cn } from '#lib/utils.ts';
	import { navFor, isActive } from './nav.ts';
	import ThemeToggle from './theme-toggle.svelte';

	let { user, children }: { user: { username: string; role: string } | null; children: Snippet } =
		$props();
	const nav = $derived(navFor(user));

	/** "/" jumps to the page's search field, unless the reader is typing or a dialog is open. */
	function focusSearch(e: KeyboardEvent) {
		if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
		const from = e.target as HTMLElement;
		if (from.closest('input, textarea, select, [contenteditable], [role="dialog"]')) return;
		const field = [
			...document.querySelectorAll<HTMLInputElement>('main input[type="search"]')
		].find((x) => x.checkVisibility());
		if (!field) return;
		e.preventDefault();
		field.focus();
		field.select();
	}
</script>

<svelte:window onkeydown={focusSearch} />

<div class="flex min-h-dvh flex-col">
	<a
		href="#main"
		class="sr-only z-50 rounded-md bg-primary px-3 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
	>
		Skip to content
	</a>
	<header class="sticky top-0 z-30 border-b bg-background/85 backdrop-blur-md">
		<div class="h-0.5 w-full brand-gradient" aria-hidden="true"></div>
		<div class="mx-auto flex h-14 max-w-6xl items-center gap-6 px-4 xl:max-w-[84rem]">
			<a href="/" class="flex items-center gap-2 font-semibold tracking-tight">
				<span
					class="grid size-7 place-items-center rounded-md brand-gradient text-xs font-bold text-white shadow-sm"
					aria-hidden="true"
				>
					CW
				</span>
				<span>Chummer <span class="text-primary">Web</span></span>
			</a>
			<nav class="hidden gap-1 md:flex" aria-label="Main">
				{#each nav as item (item.href)}
					<a
						href={item.href}
						class={cn(
							'rounded-md px-3 py-2 text-sm text-muted-foreground hover:text-foreground',
							isActive(page.url.pathname, item) && 'bg-accent text-accent-foreground'
						)}
						aria-current={isActive(page.url.pathname, item) ? 'page' : undefined}
					>
						{item.label}
					</a>
				{/each}
			</nav>
			<div class="ml-auto flex items-center gap-1 text-sm">
				{#if user}
					<a
						href="/account"
						class="flex items-center gap-2 rounded-md px-2 py-2 text-muted-foreground hover:text-foreground"
						aria-label={`Account of ${user.username}`}
					>
						<AccountIcon class="size-5" aria-hidden="true" />
						<span class="hidden sm:inline" data-testid="current-user">{user.username}</span>
					</a>
				{:else}
					<ThemeToggle />
					<a class="rounded-md px-3 py-2 hover:bg-accent" href="/login">Log in</a>
				{/if}
			</div>
		</div>
	</header>

	<main
		id="main"
		tabindex="-1"
		class="mx-auto w-full max-w-6xl flex-1 px-4 pt-4 pb-8 outline-none xl:max-w-[84rem]"
	>
		{@render children()}
	</main>

	<!-- On every page, shared sheets included: whoever gets the app's code can find its source. -->
	<footer
		class="mx-auto w-full max-w-6xl px-4 pb-[calc(5rem+env(safe-area-inset-bottom))] text-center text-xs text-muted-foreground md:pb-6 xl:max-w-[84rem]"
	>
		<a class="inline-block py-2 underline underline-offset-2" href="/about">
			About, licence and source code
		</a>
	</footer>

	<nav
		class="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
		aria-label="Tabs"
		data-testid="bottom-nav"
	>
		<ul class="flex">
			{#each nav as item (item.href)}
				{@const active = isActive(page.url.pathname, item)}
				<li class="flex-1">
					<a
						href={item.href}
						class={cn(
							'relative flex min-h-14 flex-col items-center justify-center gap-1 py-2 text-xs text-muted-foreground',
							// Six labels only fit a phone when they are a little smaller.
							nav.length > 5 && 'text-[0.6875rem] tracking-tight',
							active &&
								'font-medium text-primary before:absolute before:inset-x-6 before:top-0 before:h-0.5 before:rounded-full before:bg-primary'
						)}
						aria-current={active ? 'page' : undefined}
					>
						<item.icon class="size-5" aria-hidden="true" />
						{item.label}
					</a>
				</li>
			{/each}
		</ul>
	</nav>
</div>
