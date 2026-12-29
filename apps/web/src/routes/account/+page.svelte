<script lang="ts">
	import { enhance } from '$app/forms';
	import { Alert, Button, Card, Field } from '#lib/components/ui/index.ts';
	import ThemeToggle from '#lib/components/layout/theme-toggle.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Account · Chummer Web</title></svelte:head>

<div class="mx-auto max-w-sm space-y-4 pt-6">
	<h1 class="text-2xl font-semibold">Account</h1>
	<div class="flex items-center justify-between gap-3">
		<p class="text-sm text-muted-foreground">Signed in as {data.user?.username}.</p>
		<form method="POST" action="/logout">
			<Button type="submit" variant="outline">Log out</Button>
		</form>
	</div>
	<Card class="flex items-center justify-between gap-3">
		<h2 class="font-semibold">Theme</h2>
		<ThemeToggle showLabel />
	</Card>
	<Card class="flex items-center justify-between gap-3">
		<div>
			<h2 class="font-semibold">Two-factor login</h2>
			<p class="text-sm text-muted-foreground">
				{data.twoFactor ? 'On. Logging in needs a code.' : 'Off'}
			</p>
		</div>
		<Button variant="outline" href="/account/two-factor">
			{data.twoFactor ? 'Manage' : 'Set up'}
		</Button>
	</Card>
	{#if data.spoilers !== null}
		<Card class="flex items-center justify-between gap-3">
			<div>
				<h2 class="font-semibold">Campaign spoilers</h2>
				<p class="text-sm text-muted-foreground" data-testid="spoilers">
					{data.spoilers
						? 'Shown. You see hidden NPCs, private events and notes, and the full initiative tracker in every campaign.'
						: 'Off. In campaigns of other GMs you see no hidden NPCs, private events or notes, and fights the way players do.'}
				</p>
			</div>
			<form method="POST" action="?/spoilers" use:enhance>
				<input type="hidden" name="show" value={data.spoilers ? 'no' : 'yes'} />
				<Button
					type="submit"
					variant="outline"
					aria-label="{data.spoilers ? 'Hide' : 'Show'} spoilers"
				>
					{data.spoilers ? 'Hide' : 'Show'}
				</Button>
			</form>
		</Card>
	{/if}
	<Card>
		<form method="POST" action="?/password" class="space-y-4" use:enhance>
			<h2 class="font-semibold">Change password</h2>
			{#if form && 'message' in form}<Alert>{form.message}</Alert>{/if}
			{#if form && 'ok' in form}
				<p class="text-sm" role="status">Password changed. Other devices are logged out.</p>
			{/if}
			<Field
				label="Current password"
				name="current"
				type="password"
				autocomplete="current-password"
				required
			/>
			<Field
				label="New password"
				name="password"
				type="password"
				autocomplete="new-password"
				required
				minlength={8}
			/>
			<Field
				label="Confirm new password"
				name="confirm"
				type="password"
				autocomplete="new-password"
				required
			/>
			<Button type="submit" class="w-full">Change password</Button>
		</form>
	</Card>
</div>
