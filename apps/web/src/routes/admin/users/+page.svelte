<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import {
		Alert,
		Button,
		Card,
		Field,
		Input,
		Sheet,
		confirmFirst
	} from '#lib/components/ui/index.ts';
	import { LiveSearch } from '#lib/components/live-search.svelte.ts';
	import { shortDate } from '#lib/format-date.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const search = new LiveSearch(untrack(() => data.q));
	let createOpen = $state(false);
	let passwordFor = $state<{ id: string; username: string } | null>(null);

	const messages: Record<string, string> = {
		'admin.user.create': 'User created.',
		'admin.user.ban': 'User disabled.',
		'admin.user.unban': 'User enabled.',
		'admin.user.delete': 'User deleted.',
		'admin.user.role': 'Role changed.',
		'admin.user.password': 'Password reset. The user has been logged out everywhere.',
		'admin.user.two-factor.off':
			'Two-factor login turned off. The user has been logged out everywhere.',
		'admin.invite.create': 'Invite link created.',
		'admin.invite.revoke': 'Invite revoked.'
	};
</script>

<svelte:head><title>Users · Admin · Chummer Web</title></svelte:head>

<section class="space-y-4">
	<div class="flex items-center justify-between gap-2">
		<h1 class="text-2xl font-semibold">Users</h1>
		<Button onclick={() => (createOpen = true)}>New user</Button>
	</div>

	{#if form?.message}
		<Alert>{form.message}</Alert>
	{:else if form?.ok && form.action}
		<Alert variant="success">{messages[form.action] ?? 'Done.'}</Alert>
	{/if}

	<form method="GET" class="flex gap-2" role="search">
		<Input
			name="q"
			type="search"
			placeholder="Search users"
			bind:value={search.query}
			oninput={search.soon}
			aria-label="Search users"
		/>
	</form>

	<ul class="divide-y rounded-xl border bg-card" data-testid="user-list">
		{#each data.users as u (u.id)}
			<li class="flex flex-wrap items-center gap-2 p-3">
				<div class="min-w-0 flex-1">
					<p class="truncate font-medium">
						{u.username}
						{#if u.role === 'admin'}<span
								class="ml-1 rounded bg-accent px-1.5 py-0.5 text-xs text-accent-foreground"
							>
								admin
							</span>{/if}
						{#if u.banned}<span
								class="ml-1 rounded bg-destructive/20 px-1.5 py-0.5 text-xs text-destructive"
							>
								disabled
							</span>{/if}
						{#if u.twoFactor}<span
								class="ml-1 rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground"
							>
								two-factor
							</span>{/if}
					</p>
					<p class="text-xs text-muted-foreground">Joined {shortDate(u.createdAt)}</p>
				</div>
				{#if u.id !== data.me}
					<div class="flex flex-wrap gap-1">
						<form method="POST" action="?/setRole" use:enhance>
							<input type="hidden" name="userId" value={u.id} />
							<input type="hidden" name="role" value={u.role === 'admin' ? 'user' : 'admin'} />
							<Button
								size="sm"
								variant="outline"
								type="submit"
								{...confirmFirst(
									u.role === 'admin'
										? {
												title: `Make ${u.username} a user?`,
												text: "They can no longer manage users and rules data, or open other people's characters.",
												action: 'Make user'
											}
										: {
												title: `Make ${u.username} an admin?`,
												text: 'They can then manage users and rules data, and open every character.',
												action: 'Make admin',
												destructive: false
											}
								)}
							>
								{u.role === 'admin' ? 'Make user' : 'Make admin'}
							</Button>
						</form>
						<Button
							size="sm"
							variant="outline"
							onclick={() => (passwordFor = { id: u.id, username: u.username })}
						>
							Reset password
						</Button>
						{#if u.twoFactor}
							<form method="POST" action="?/twoFactorOff" use:enhance>
								<input type="hidden" name="userId" value={u.id} />
								<Button
									size="sm"
									variant="outline"
									type="submit"
									{...confirmFirst({
										title: `Turn off two-factor login for ${u.username}?`,
										text: 'Their password alone is enough to sign in, until they set it up again.',
										action: 'Turn off'
									})}
								>
									Turn off two-factor
								</Button>
							</form>
						{/if}
						<form method="POST" action={u.banned ? '?/unban' : '?/ban'} use:enhance>
							<input type="hidden" name="userId" value={u.id} />
							<Button size="sm" variant="outline" type="submit">
								{u.banned ? 'Enable' : 'Disable'}
							</Button>
						</form>
						<form method="POST" action="?/delete" use:enhance>
							<input type="hidden" name="userId" value={u.id} />
							<Button
								size="sm"
								variant="destructive"
								type="submit"
								{...confirmFirst({
									title: `Delete ${u.username}?`,
									text: 'Everything they own is deleted too. This cannot be undone.',
									action: 'Delete user'
								})}
							>
								Delete
							</Button>
						</form>
					</div>
				{:else}
					<span class="text-xs text-muted-foreground">You</span>
				{/if}
			</li>
		{:else}
			<li class="p-3 text-sm text-muted-foreground">No users match.</li>
		{/each}
	</ul>

	{#if data.registration === 'invite'}
		<Card class="space-y-3">
			<h2 class="font-medium">Invite links</h2>
			<p class="text-sm text-muted-foreground">
				Sign-up is invite only. Each link works once and expires after 14 days.
			</p>
			<form method="POST" action="?/invite" class="flex gap-2" use:enhance>
				<Input name="note" placeholder="Who is it for? (optional)" aria-label="Invite note" />
				<Button type="submit">Create link</Button>
			</form>
			<ul class="space-y-2" data-testid="invite-list">
				{#each data.invites as i (i.token)}
					<li class="flex items-center gap-2">
						<Input
							readonly
							value={i.url}
							aria-label={`Invite link${i.note ? ` for ${i.note}` : ''}`}
							onfocus={(e: FocusEvent & { currentTarget: HTMLInputElement }) =>
								e.currentTarget.select()}
						/>
						<form method="POST" action="?/revokeInvite" use:enhance>
							<input type="hidden" name="token" value={i.token} />
							<Button
								size="sm"
								variant="ghost"
								type="submit"
								{...confirmFirst({
									title: 'Revoke this invite?',
									text: 'The link stops working. You can create another.',
									action: 'Revoke invite'
								})}
							>
								Revoke
							</Button>
						</form>
					</li>
				{/each}
			</ul>
		</Card>
	{:else}
		<p class="text-sm text-muted-foreground">Sign-up mode: {data.registration}.</p>
	{/if}
</section>

<Sheet bind:open={createOpen} title="New user">
	<form
		method="POST"
		action="?/create"
		class="space-y-4"
		use:enhance={() =>
			async ({ result, update }) => {
				await update();
				if (result.type === 'success') createOpen = false;
			}}
	>
		<Field
			label="Username"
			name="username"
			autocapitalize="none"
			required
			minlength={3}
			maxlength={32}
		/>
		<Field
			label="Password"
			name="password"
			type="password"
			autocomplete="new-password"
			required
			minlength={8}
		/>
		<label class="flex items-center gap-2 text-sm">
			<input type="checkbox" name="role" value="admin" class="rounded" /> Admin
		</label>
		<Button type="submit" class="w-full">Create user</Button>
	</form>
</Sheet>

<Sheet
	open={passwordFor !== null}
	title={`Reset password for ${passwordFor?.username ?? ''}`}
	onOpenChange={(o: boolean) => {
		if (!o) passwordFor = null;
	}}
>
	{#if passwordFor}
		<form
			method="POST"
			action="?/resetPassword"
			class="space-y-4"
			use:enhance={() =>
				async ({ update }) => {
					await update();
					passwordFor = null;
				}}
		>
			<input type="hidden" name="userId" value={passwordFor.id} />
			<Field
				label="New password"
				name="password"
				type="password"
				autocomplete="new-password"
				required
				minlength={8}
			/>
			<Button type="submit" class="w-full">Reset password</Button>
		</form>
	{/if}
</Sheet>
