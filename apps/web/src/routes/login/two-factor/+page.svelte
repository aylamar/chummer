<script lang="ts">
	import { enhance } from '$app/forms';
	import { Alert, Button, Card, Field } from '#lib/components/ui/index.ts';
	import type { PageProps } from './$types';

	let { form }: PageProps = $props();
	let pending = $state(false);
	let backup = $state(false);
</script>

<svelte:head><title>Enter your code · Chummer Web</title></svelte:head>

<div class="mx-auto max-w-sm space-y-4 pt-6">
	<h1 class="text-2xl font-semibold">Enter your code</h1>
	<Card>
		<form
			method="POST"
			class="space-y-4"
			use:enhance={() => {
				pending = true;
				return async ({ update }) => {
					await update();
					pending = false;
				};
			}}
		>
			{#if form?.message}
				<Alert>
					{form.message}
					{#if form.again}<a class="underline" href="/login">Log in again</a>{/if}
				</Alert>
			{/if}
			{#if backup}
				<Field
					label="Backup code"
					name="code"
					autocomplete="off"
					autocapitalize="none"
					spellcheck={false}
					required
					hint="One of the codes you saved when you turned on two-factor login. Each works once."
				/>
			{:else}
				<Field
					label="Code"
					name="code"
					inputmode="numeric"
					autocomplete="one-time-code"
					required
					hint="The 6-digit code for Chummer Web in your authenticator app."
				/>
			{/if}
			<Button type="submit" class="w-full" disabled={pending}>Log in</Button>
		</form>
	</Card>
	<div class="text-center">
		<Button variant="link" onclick={() => (backup = !backup)}>
			{backup ? 'Use your authenticator app' : 'Use a backup code'}
		</Button>
		<p class="text-sm text-muted-foreground">
			Lost both? Ask an admin to turn off two-factor login for you.
		</p>
	</div>
</div>
