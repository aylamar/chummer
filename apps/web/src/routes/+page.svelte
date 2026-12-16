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
			href: '/characters',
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
	<div class="space-y-4">
		<p class="text-sm font-medium tracking-wide text-secondary uppercase">Shadowrun 5e</p>
		<h1 class="text-4xl font-bold tracking-tight md:text-5xl">
			<span class="brand-gradient bg-clip-text text-transparent">Chummer Web</span>
		</h1>
		<p class="max-w-2xl text-lg text-muted-foreground">
			A self-hosted character manager that reads Chummer5a data files and imports .chum5 characters.
			Build at the table on your phone, track karma and nuyen in career mode, and share read-only
			sheets.
		</p>
		<div class="flex flex-wrap gap-2">
			{#if data.user}
				<Button href="/characters" size="lg">Your characters</Button>
				<Button href="/characters/new" size="lg" variant="outline">New character</Button>
			{:else}
				<Button href="/login" size="lg">Log in</Button>
				<Button href="/signup" size="lg" variant="outline">Sign up</Button>
			{/if}
		</div>
	</div>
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
