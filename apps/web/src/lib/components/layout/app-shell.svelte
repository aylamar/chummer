<!--
	Responsive shell: a top bar with inline navigation on tablets and desktops,
	and a fixed bottom tab bar on phones.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import { cn } from '#lib/utils.ts';
	import { navFor, isActive } from './nav.ts';

	let { user, children }: { user: { username: string; role: string } | null; children: Snippet } =
		$props();
	const nav = $derived(navFor(user));
</script>

<div class="flex min-h-dvh flex-col">
	<header class="sticky top-0 z-30 border-b bg-background/90 backdrop-blur">
		<div class="mx-auto flex h-14 max-w-6xl items-center gap-6 px-4">
			<a href="/" class="font-semibold tracking-tight">Chummer Web</a>
			<nav class="hidden gap-1 md:flex" aria-label="Main">
				{#each nav as item (item.href)}
					<a
						href={item.href}
						class={cn(
							'rounded-md px-3 py-2 text-sm text-muted-foreground hover:text-foreground',
							isActive(page.url.pathname, item.href) && 'bg-accent text-accent-foreground'
						)}
						aria-current={isActive(page.url.pathname, item.href) ? 'page' : undefined}
					>
						{item.label}
					</a>
				{/each}
			</nav>
			<div class="ml-auto flex items-center gap-2 text-sm">
				{#if user}
					<span class="hidden text-muted-foreground sm:inline" data-testid="current-user">
						{user.username}
					</span>
					<form method="POST" action="/logout">
						<button class="rounded-md px-3 py-2 hover:bg-accent" type="submit">Log out</button>
					</form>
				{:else}
					<a class="rounded-md px-3 py-2 hover:bg-accent" href="/login">Log in</a>
				{/if}
			</div>
		</div>
	</header>

	<main class="mx-auto w-full max-w-6xl flex-1 px-4 pt-4 pb-24 md:pb-8">
		{@render children()}
	</main>

	<nav
		class="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
		aria-label="Tabs"
		data-testid="bottom-nav"
	>
		<ul class="flex">
			{#each nav as item (item.href)}
				{@const active = isActive(page.url.pathname, item.href)}
				<li class="flex-1">
					<a
						href={item.href}
						class={cn(
							'flex flex-col items-center gap-1 py-2 text-xs text-muted-foreground',
							active && 'text-primary'
						)}
						aria-current={active ? 'page' : undefined}
					>
						<item.icon class="size-5" />
						{item.label}
					</a>
				</li>
			{/each}
		</ul>
	</nav>
</div>
