<script lang="ts">
	import { enhance } from '$app/forms';
	import { Alert, Button, Card, Field } from '#lib/components/ui/index.ts';
	import ChoiceSetting from './choice-setting.svelte';
	import ThemeSetting from './theme-setting.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const startPages = $derived([
		{ value: 'home' as const, label: 'Home' },
		{ value: 'characters' as const, label: 'Characters' },
		{ value: 'character' as const, label: 'Last opened character' },
		{ value: 'campaign' as const, label: 'Last opened campaign' },
		// Only for someone who runs a campaign, or did when they chose it.
		...(data.runsCampaign || data.user?.settings.start === 'gm'
			? [{ value: 'gm' as const, label: 'GM screen' }]
			: []),
		{ value: 'last' as const, label: 'Where I left off' }
	]);
</script>

<svelte:head><title>Account settings · Chummer Web</title></svelte:head>

<div class="mx-auto max-w-sm space-y-4 pt-6">
	<h1 class="text-2xl font-semibold">Account settings</h1>
	<div class="flex items-center justify-between gap-3">
		<p class="text-sm text-muted-foreground">Signed in as {data.user?.username}.</p>
		<form method="POST" action="/logout">
			<Button type="submit" variant="outline">Log out</Button>
		</form>
	</div>
	<h2 class="pt-2 text-lg font-semibold">Settings</h2>
	<Card>
		<ThemeSetting saved={data.user?.settings.theme ?? null} />
	</Card>
	{#if data.user}
		{@const s = data.user.settings}
		<Card class="divide-y">
			<ChoiceSetting
				name="start"
				label="After logging in, open"
				hint="If that page is gone, Home opens instead."
				value={s.start}
				options={startPages}
			/>
			<ChoiceSetting
				name="dice"
				label="Dice"
				hint="How the dice roller starts. You can switch for any roll."
				value={s.dice}
				options={[
					{ value: 'app', label: 'Roll in the app' },
					{ value: 'own', label: 'Roll real dice and type in the result' }
				]}
			/>
			<ChoiceSetting
				name="weekStart"
				label="Weeks start on"
				hint="For campaign calendars."
				value={s.weekStart}
				options={[
					{ value: 'sunday', label: 'Sunday' },
					{ value: 'monday', label: 'Monday' },
					{ value: 'saturday', label: 'Saturday' }
				]}
			/>
		</Card>
	{/if}
	<Card class="flex items-center justify-between gap-3">
		<div>
			<h3 class="font-semibold">Rulebook PDFs</h3>
			<p class="text-sm text-muted-foreground">
				Open your own PDFs from page references. Set up on each device.
			</p>
		</div>
		<Button variant="outline" href="/books">Choose PDFs</Button>
	</Card>
	{#if data.spoilers !== null}
		<Card class="flex items-center justify-between gap-3">
			<div>
				<h3 class="font-semibold">Campaign spoilers</h3>
				<p class="text-sm text-muted-foreground" data-testid="spoilers">
					{data.spoilers
						? 'Shown. You see hidden NPCs, private events and notes, and the full initiative tracker in every campaign.'
						: 'Off. In campaigns of other GMs you see no hidden NPCs, private events or notes, and fights the way players do.'}
				</p>
				<p class="mt-1 text-xs text-muted-foreground">Only admins have this setting.</p>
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
	<h2 class="pt-2 text-lg font-semibold">Login</h2>
	<Card class="flex items-center justify-between gap-3">
		<div>
			<h3 class="font-semibold">Two-factor login</h3>
			<p class="text-sm text-muted-foreground">
				{data.twoFactor ? 'On. Logging in needs a code.' : 'Off'}
			</p>
		</div>
		<Button variant="outline" href="/account/two-factor">
			{data.twoFactor ? 'Manage' : 'Set up'}
		</Button>
	</Card>
	<Card>
		<form method="POST" action="?/password" class="space-y-4" use:enhance>
			<h3 class="font-semibold">Change password</h3>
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
