<script lang="ts">
	import { enhance } from '$app/forms';
	import { Alert, Button, Card, Field } from '#lib/components/ui/index.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Sign up · Chummer Web</title></svelte:head>

<div class="mx-auto max-w-sm space-y-4 pt-6">
	<h1 class="text-2xl font-semibold">Sign up</h1>
	{#if !data.allowed}
		<Alert variant="info">{data.reason}</Alert>
		<p class="text-sm text-muted-foreground">
			Already have an account? <a class="text-primary underline" href="/login">Log in</a>
		</p>
	{:else}
		<Card>
			<form method="POST" class="space-y-4" use:enhance>
				{#if form?.message}<Alert>{form.message}</Alert>{/if}
				<input type="hidden" name="invite" value={data.invite} />
				<Field
					label="Username"
					name="username"
					autocomplete="username"
					autocapitalize="none"
					required
					minlength={3}
					maxlength={32}
					value={form?.username ?? ''}
					hint="Letters, numbers, dots, dashes and underscores."
				/>
				<Field
					label="Password"
					name="password"
					type="password"
					autocomplete="new-password"
					required
					minlength={8}
				/>
				<Field
					label="Confirm password"
					name="confirm"
					type="password"
					autocomplete="new-password"
					required
				/>
				<Button type="submit" class="w-full">Create account</Button>
			</form>
		</Card>
		<p class="text-xs text-muted-foreground">
			The admins of this server can see every account and character, including yours.
		</p>
	{/if}
</div>
