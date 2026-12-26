<script lang="ts">
	import BookIcon from '@lucide/svelte/icons/book-open';
	import UploadIcon from '@lucide/svelte/icons/upload';
	import UserPlusIcon from '@lucide/svelte/icons/user-plus';
	import { Button, Card } from '#lib/components/ui/index.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const actions = [
		{
			href: '/characters/new',
			title: 'Build a runner',
			text: 'Priority, Sum to Ten, point buy or life modules, checked against the rules as you go.',
			icon: UserPlusIcon
		},
		{
			href: '/characters?import=1',
			title: 'Import from Chummer',
			text: 'Bring in .chum5 and .chum5lz files, with a report of anything the ruleset lacks.',
			icon: UploadIcon
		},
		{
			href: '/rules',
			title: 'Browse the rules',
			text: 'Search qualities, gear, spells and more from your Chummer data files.',
			icon: BookIcon
		}
	];
</script>

<section class="space-y-8 py-2 md:py-8">
	{#if data.user}
		<div class="flex flex-wrap items-center justify-between gap-3">
			<h1 class="text-2xl font-semibold">
				{data.recent.length ? 'Pick up where you left off' : 'Welcome to Chummer Web'}
			</h1>
			{#if data.recent.length}
				<a href="/characters" class="text-sm text-primary underline underline-offset-2">
					All characters
				</a>
			{/if}
		</div>
	{:else}
		<div class="space-y-4">
			<p class="text-sm font-medium tracking-wide text-secondary uppercase">Shadowrun 5e</p>
			<h1 class="text-4xl font-bold tracking-tight md:text-5xl">
				<span class="brand-gradient bg-clip-text text-transparent">Chummer Web</span>
			</h1>
			<p class="max-w-2xl text-lg text-muted-foreground">
				A self-hosted character manager that reads Chummer5a data files and imports .chum5
				characters. Build at the table on your phone, track karma and nuyen in career mode, and
				share read-only sheets.
			</p>
			<div class="flex flex-wrap gap-2">
				<Button href="/login" size="lg">Log in</Button>
				<Button href="/signup" size="lg" variant="outline">Sign up</Button>
			</div>
		</div>
	{/if}
	{#if data.recent.length}
		<div data-testid="recent">
			<ul class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
				{#each data.recent as c (c.id)}
					<li>
						<a
							href="/characters/{c.id}"
							class="flex items-center gap-3 rounded-xl border bg-card p-3 transition-colors hover:border-primary/60"
						>
							{#if c.portraitId}
								<img
									src="/characters/{c.id}/portraits/{c.portraitId}"
									alt=""
									class="size-12 shrink-0 rounded-md border object-cover"
								/>
							{:else}
								<span
									class="grid size-12 shrink-0 place-items-center rounded-md border bg-muted text-lg font-semibold text-muted-foreground"
									aria-hidden="true"
								>
									{[...c.name][0]?.toUpperCase() ?? '?'}
								</span>
							{/if}
							<span class="min-w-0">
								<span class="block truncate font-medium">{c.name}</span>
								<span class="block truncate text-sm text-muted-foreground">
									{c.metatype} · {c.career ? 'Career' : 'Creation'}
								</span>
							</span>
						</a>
					</li>
				{/each}
			</ul>
		</div>
	{/if}
	<ul class="grid gap-3 md:grid-cols-3">
		{#each actions as a (a.href)}
			<li>
				<a
					href={a.href}
					class="group block h-full rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
				>
					<Card class="h-full transition-colors group-hover:border-primary/60">
						<span
							class="mb-3 inline-grid size-9 place-items-center rounded-lg bg-accent text-accent-foreground"
						>
							<a.icon class="size-5" aria-hidden="true" />
						</span>
						<h2 class="font-semibold">{a.title}</h2>
						<p class="mt-1 text-sm text-muted-foreground">{a.text}</p>
					</Card>
				</a>
			</li>
		{/each}
	</ul>
</section>
