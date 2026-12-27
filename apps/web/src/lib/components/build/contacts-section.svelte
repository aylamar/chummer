<script lang="ts">
	import { Button, DisclosureRow, FilterBar, Input } from '#lib/components/ui/index.ts';
	import { matches } from '../search.ts';
	import type { Editor } from './editor.svelte.ts';
	import LinkedCharacter from './linked-character.svelte';
	import SavedField from './saved-field.svelte';
	import Stepper from './stepper.svelte';

	let { editor }: { editor: Editor } = $props();
	let name = $state('');
	let role = $state('');
	let query = $state('');
	let opened = $state<Record<string, boolean>>({});
	const contacts = $derived(editor.doc.contacts);
	const shown = $derived(contacts.filter((c) => matches(query, c.name, c.role, c.location)));
	const TEXTS = [
		{ key: 'name', label: 'Name' },
		{ key: 'role', label: 'Role' },
		{ key: 'location', label: 'Location' }
	] as const;
	const rewrite = (id: string, key: (typeof TEXTS)[number]['key'] | 'notes', value: string) =>
		void editor.send([{ type: 'updateContact', id, [key]: value }]);
	const summary = (c: (typeof contacts)[number]) =>
		[
			c.role,
			c.location,
			`Connection ${c.connection}`,
			`Loyalty ${c.loyalty}`,
			...flags.filter((f) => isSet(c, f.key)).map((f) => f.label)
		]
			.filter(Boolean)
			.join(' · ');
	const isSet = (c: (typeof contacts)[number], key: (typeof flags)[number]['key']) =>
		key === 'enemy' ? c.type === 'Enemy' : c[key];
	// Port of Chummer's ContactControl checkboxes: Enemy, Group, Family and Blackmail.
	const flags = [
		{ key: 'enemy', label: 'Enemy' },
		{ key: 'group', label: 'Group' },
		{ key: 'family', label: 'Family' },
		{ key: 'blackmail', label: 'Blackmail' }
	] as const;
</script>

<div class="space-y-3">
	<form
		class="flex flex-wrap gap-2"
		onsubmit={(e) => {
			e.preventDefault();
			// A new contact opens, ready for its connection and loyalty.
			void editor.send([{ type: 'addContact', name, role }]).then((ok) => {
				const added = editor.doc.contacts.at(-1);
				if (ok && added) opened[added.id] = true;
			});
			name = '';
			role = '';
		}}
	>
		<Input bind:value={name} placeholder="Name" aria-label="Contact name" class="min-w-32 flex-1" />
		<Input
			bind:value={role}
			placeholder="Role, e.g. Fixer"
			aria-label="Contact role"
			class="min-w-32 flex-1"
		/>
		<Button type="submit" variant="outline">Add contact</Button>
	</form>
	{#if contacts.length > 8}<FilterBar bind:query label="Search contacts" />{/if}
	<ul class="divide-y" data-testid="contact-editor">
		{#each shown as c (c.id)}
			<DisclosureRow
				title={c.name || 'Unnamed'}
				subtitle={summary(c)}
				bind:open={() => opened[c.id] ?? false, (v) => (opened[c.id] = v)}
			>
				<div class="grid gap-3 sm:grid-cols-3">
					{#each TEXTS as t (t.key)}
						<label class="space-y-1 text-sm">
							<span class="block text-muted-foreground">{t.label}</span>
							<SavedField
								value={c[t.key]}
								maxlength={200}
								onsave={(v: string) => rewrite(c.id, t.key, v)}
							/>
						</label>
					{/each}
				</div>
				<div class="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
					<span class="flex items-center gap-2">
						Connection
						<Stepper
							label="{c.name} connection"
							value={c.connection}
							min={1}
							max={12}
							onchange={(v: number) =>
								void editor.send([{ type: 'updateContact', id: c.id, connection: v }])}
						/>
					</span>
					<span class="flex items-center gap-2">
						Loyalty
						<Stepper
							label="{c.name} loyalty"
							value={c.loyalty}
							min={1}
							max={6}
							onchange={(v: number) =>
								void editor.send([{ type: 'updateContact', id: c.id, loyalty: v }])}
						/>
					</span>
				</div>
				<div class="flex flex-wrap gap-x-5 gap-y-1 text-sm">
					{#each flags as f (f.key)}
						<label class="flex min-h-9 items-center gap-2">
							<input
								type="checkbox"
								aria-label="{c.name || 'Unnamed'} {f.label}"
								checked={isSet(c, f.key)}
								onchange={(e) =>
									void editor.send([
										{ type: 'updateContact', id: c.id, [f.key]: e.currentTarget.checked }
									])}
							/>
							{f.label}
						</label>
					{/each}
				</div>
				<label class="block space-y-1 text-sm">
					<span class="block text-muted-foreground">Notes</span>
					<SavedField
						multiline
						value={c.notes ?? ''}
						onsave={(v: string) => rewrite(c.id, 'notes', v)}
					/>
				</label>
				<div class="flex flex-wrap items-center justify-between gap-2">
					<LinkedCharacter
						{editor}
						label={c.name || 'Unnamed'}
						value={c.linkedCharacter}
						onchange={(linkedCharacter: string | null) =>
							void editor.send([{ type: 'updateContact', id: c.id, linkedCharacter }])}
					/>
					<Button
						size="sm"
						variant="ghost"
						type="button"
						aria-label="Remove {c.name || 'Unnamed'}"
						onclick={() => void editor.send([{ type: 'removeContact', id: c.id }])}
					>
						Remove
					</Button>
				</div>
			</DisclosureRow>
		{:else}
			<li class="py-2 text-sm text-muted-foreground">
				{contacts.length ? 'No contact matches the search.' : 'No contacts yet.'}
			</li>
		{/each}
	</ul>
</div>
