<script lang="ts">
	import { enhance } from '$app/forms';
	import { Alert, Button, Card, Field } from '#lib/components/ui/index.ts';
	import type { PageProps } from './$types';

	let { form }: PageProps = $props();
	let pending = $state(false);
</script>

<svelte:head><title>Log in · Chummer Web</title></svelte:head>

<div class="mx-auto max-w-sm space-y-4 pt-6">
	<h1 class="text-2xl font-semibold">Log in</h1>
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
			{#if form?.message}<Alert>{form.message}</Alert>{/if}
			<Field
				label="Username"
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
				autocomplete="current-password"
				required
			/>
			<Button type="submit" class="w-full" disabled={pending}>Log in</Button>
		</form>
	</Card>
	<p class="text-center text-sm text-muted-foreground">
		No account? <a class="text-primary underline" href="/signup">Sign up</a>
	</p>
</div>
