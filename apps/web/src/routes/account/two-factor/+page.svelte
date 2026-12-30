<script lang="ts">
	import { enhance } from '$app/forms';
	import { Alert, Button, Card, Field } from '#lib/components/ui/index.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	type Setup = { uri: string; secret: string; qr: string };
	// Kept apart from `form`, which a wrong code replaces.
	let kept = $state<Setup | null>(null);
	const setup = $derived(kept ?? (form && 'setup' in form ? form.setup : null) ?? null);
	const message = $derived(form && 'message' in form ? form.message : null);
	const codes = $derived(form && 'codes' in form ? form.codes : null);

	const codesFile = $derived(
		`data:text/plain;charset=utf-8,${encodeURIComponent(
			`Backup codes for Chummer Web (${data.user?.username})\nEach code works once.\n\n${codes?.join('\n')}\n`
		)}`
	);
</script>

<svelte:head><title>Two-factor login · Chummer Web</title></svelte:head>

<div class="mx-auto max-w-sm space-y-4 pt-6">
	<div class="space-y-1">
		<a class="text-sm text-muted-foreground hover:underline" href="/account">← Account</a>
		<h1 class="text-2xl font-semibold">Two-factor login</h1>
	</div>
	{#if message}<Alert>{message}</Alert>{/if}

	{#if codes}
		<Alert variant="success">
			{form && 'turnedOn' in form && form.turnedOn
				? 'Two-factor login is on. Other devices are logged out.'
				: 'You have new backup codes. The old ones no longer work.'}
		</Alert>
		<Card class="space-y-4">
			<h2 class="font-semibold">Save your backup codes</h2>
			<p class="text-sm">
				If you lose your phone, log in with one of these instead of a code from the app. Each works
				once. They are not shown again.
			</p>
			<ul class="grid grid-cols-2 gap-2 text-center font-mono" data-testid="backup-codes">
				{#each codes as code (code)}<li>{code}</li>{/each}
			</ul>
			<Button variant="outline" class="w-full" href={codesFile} download="chummer-backup-codes.txt">
				Download
			</Button>
			<Button class="w-full" href="/account">I saved them</Button>
		</Card>
	{:else if data.on}
		<p class="text-sm">
			On. After your password, logging in asks for a code from your authenticator app.
		</p>
		<Card>
			<form method="POST" action="?/codes" class="space-y-4" use:enhance>
				<h2 class="font-semibold">New backup codes</h2>
				<p class="text-sm text-muted-foreground">
					Replaces your old backup codes, for example when you have used most of them.
				</p>
				<Field
					label="Password"
					id="codes-password"
					name="password"
					type="password"
					autocomplete="current-password"
					required
				/>
				<Button type="submit" variant="outline" class="w-full">Make new codes</Button>
			</form>
		</Card>
		<Card>
			<form
				method="POST"
				action="?/off"
				class="space-y-4"
				use:enhance={() => {
					kept = null;
				}}
			>
				<h2 class="font-semibold">Turn off</h2>
				<p class="text-sm text-muted-foreground">
					Your password alone will log you in again. To move to a new phone, turn this off and set
					it up again.
				</p>
				<Field
					label="Password"
					id="off-password"
					name="password"
					type="password"
					autocomplete="current-password"
					required
				/>
				<Button type="submit" variant="destructive" class="w-full">
					Turn off two-factor login
				</Button>
			</form>
		</Card>
	{:else if setup}
		<Card class="space-y-4">
			<h2 class="font-semibold">1. Add Chummer Web to your app</h2>
			<p class="text-sm">Scan this with your authenticator app.</p>
			<img
				src={setup.qr}
				alt="QR code for your authenticator app"
				class="mx-auto size-52 rounded-md bg-white"
			/>
			<p class="text-sm">
				On this phone? <a class="text-primary underline" href={setup.uri} rel="external">
					Open your authenticator app
				</a>, or enter this key in it:
			</p>
			<p class="rounded-md bg-muted p-2 font-mono text-sm break-all" data-testid="secret">
				{setup.secret}
			</p>
		</Card>
		<Card>
			<form method="POST" action="?/confirm" class="space-y-4" use:enhance>
				<h2 class="font-semibold">2. Enter the code it shows</h2>
				<Field
					label="Code"
					name="code"
					inputmode="numeric"
					autocomplete="one-time-code"
					required
					hint="6 digits. They change every 30 seconds."
				/>
				<Button type="submit" class="w-full">Turn on two-factor login</Button>
			</form>
		</Card>
	{:else}
		{#if form && 'off' in form}
			<Alert variant="success">Two-factor login is off.</Alert>
		{/if}
		<p class="text-sm">
			Two-factor login is optional. When it is on, logging in takes your password and a code from
			your phone, so a stolen password is not enough.
		</p>
		<p class="text-sm">
			You need an authenticator app, such as Google Authenticator, Aegis or 1Password.
		</p>
		<Card>
			<form
				method="POST"
				action="?/start"
				class="space-y-4"
				use:enhance={() =>
					async ({ result, update }) => {
						if (result.type === 'success') kept = (result.data?.setup as Setup) ?? null;
						await update();
					}}
			>
				<Field
					label="Password"
					name="password"
					type="password"
					autocomplete="current-password"
					required
				/>
				<Button type="submit" class="w-full">Set up</Button>
			</form>
		</Card>
	{/if}
</div>
