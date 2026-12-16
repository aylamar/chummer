<script lang="ts">
	import { Button, Input } from '#lib/components/ui/index.ts';
	import type { Editor } from './editor.svelte.ts';
	import LinkedCharacter from './linked-character.svelte';
	import Stepper from './stepper.svelte';

	let { editor }: { editor: Editor } = $props();
	let name = $state('');
	let role = $state('');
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
			void editor.send([{ type: 'addContact', name, role }]);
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
	<ul class="divide-y" data-testid="contact-editor">
		{#each editor.doc.contacts as c (c.id)}
			<li class="flex flex-wrap items-center gap-3 py-2">
				<span class="min-w-0 flex-1">
					<span class="block font-medium">{c.name || 'Unnamed'}</span>
					<span class="block text-xs text-muted-foreground">{c.role}</span>
				</span>
				<span class="flex items-center gap-1 text-xs text-muted-foreground">
					C <Stepper
						label="{c.name} connection"
						value={c.connection}
						min={1}
						max={12}
						onchange={(v: number) =>
							void editor.send([{ type: 'updateContact', id: c.id, connection: v }])}
					/>
				</span>
				<span class="flex items-center gap-1 text-xs text-muted-foreground">
					L <Stepper
						label="{c.name} loyalty"
						value={c.loyalty}
						min={1}
						max={6}
						onchange={(v: number) =>
							void editor.send([{ type: 'updateContact', id: c.id, loyalty: v }])}
					/>
				</span>
				<span class="flex basis-full flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
					{#each flags as f (f.key)}
						<label class="flex items-center gap-1">
							<input
								type="checkbox"
								aria-label="{c.name || 'Unnamed'} {f.label}"
								checked={f.key === 'enemy' ? c.type === 'Enemy' : c[f.key]}
								onchange={(e) =>
									void editor.send([
										{ type: 'updateContact', id: c.id, [f.key]: e.currentTarget.checked }
									])}
							/>
							{f.label}
						</label>
					{/each}
				</span>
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
					onclick={() => void editor.send([{ type: 'removeContact', id: c.id }])}
				>
					Remove
				</Button>
			</li>
		{:else}
			<li class="py-2 text-sm text-muted-foreground">No contacts yet.</li>
		{/each}
	</ul>
</div>
