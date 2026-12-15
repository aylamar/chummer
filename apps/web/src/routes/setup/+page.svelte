<script lang="ts">
	import { enhance } from '$app/forms';
	import { Alert, Button, Card, Field } from '#lib/components/ui/index.ts';
	import type { PageProps } from './$types';

	let { form }: PageProps = $props();
</script>

<svelte:head><title>Set up · Chummer Web</title></svelte:head>

<div class="mx-auto max-w-sm space-y-4 pt-6">
	<h1 class="text-2xl font-semibold">Set up Chummer Web</h1>
	<p class="text-sm text-muted-foreground">
		Create the admin account. Admins manage users and upload Chummer's rules data.
	</p>
	<Card>
		<form method="POST" class="space-y-4" use:enhance>
			{#if form?.message}<Alert>{form.message}</Alert>{/if}
			<Field
				label="Admin username"
				name="username"
				autocomplete="username"
				autocapitalize="none"
				required
				value={form?.username ?? ''}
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
			<Button type="submit" class="w-full">Create admin</Button>
		</form>
	</Card>
</div>
