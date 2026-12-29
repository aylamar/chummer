<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- The rounds in a ranged weapon, with fire, reload and unload. -->
<script lang="ts">
	import type { AnyCommand, SheetWeapon } from '@chummer/engine';
	import { Button, Select, type FieldEvent } from '#lib/components/ui/index.ts';

	let {
		weapon,
		stock,
		busy,
		send
	}: {
		weapon: SheetWeapon;
		/** The ammunition there is to load. */
		stock: { id: string; name: string; qty: number }[];
		busy: boolean;
		send: (cmd: AnyCommand) => void;
	} = $props();
	const clip = $derived(weapon.clips[weapon.activeClip]);
	let choice = $state('');

	// Port of the career screen's Fire button choices: single shot, bursts, full auto and
	// suppressive fire, by the modes the weapon allows.
	const shots = $derived.by(() => {
		const has = (...modes: string[]) => modes.some((m) => weapon.modes.includes(m));
		return [
			{ n: 1, label: 'Single', ok: has('SS', 'SA') },
			{ n: 3, label: 'Burst', ok: has('SA', 'BF') },
			{ n: 6, label: 'Long burst', ok: has('BF', 'FA') },
			{ n: 10, label: 'Full auto', ok: has('FA') },
			{ n: 20, label: 'Suppressive', ok: has('FA') }
		].filter((s) => s.ok);
	});
</script>

<div class="space-y-2 text-sm" data-testid="ammo-{weapon.id}">
	<p>
		<span class="font-medium tabular-nums" data-testid="rounds">
			{clip?.rounds ?? 0}/{weapon.capacity}
		</span>
		<span class="text-muted-foreground">
			{clip?.ammo?.replace(/^Ammo: /, '') ?? (weapon.requireAmmo ? 'Empty' : '')}
		</span>
	</p>
	<div class="flex flex-wrap items-center gap-2">
		{#each shots as s (s.n)}
			<Button
				size="sm"
				variant="outline"
				type="button"
				aria-label="Fire {s.label.toLowerCase()} ({s.n}) with {weapon.name}"
				blocked={(clip?.rounds ?? 0) < s.n &&
					(clip?.rounds ? `Only ${clip.rounds} loaded` : 'Nothing is loaded')}
				disabled={busy}
				onclick={() => send({ type: 'fireWeapon', id: weapon.id, rounds: s.n })}
			>
				{s.label} ({s.n})
			</Button>
		{/each}
	</div>
	<div class="flex flex-wrap items-center gap-2">
		{#if weapon.clips.length > 1}
			<Select
				aria-label="Clip in use for {weapon.name}"
				class="h-9"
				value={weapon.activeClip}
				onchange={(e: FieldEvent<HTMLSelectElement>) =>
					send({ type: 'setActiveClip', id: weapon.id, clip: Number(e.currentTarget.value) })}
			>
				{#each weapon.clips as c, i (i)}
					<option value={i}>Clip {i + 1}: {c.rounds}</option>
				{/each}
			</Select>
		{/if}
		{#if weapon.requireAmmo}
			<Select aria-label="Ammunition for {weapon.name}" class="h-9 max-w-48" bind:value={choice}>
				<option value="">{clip?.ammo ? 'Same rounds' : 'Choose rounds'}</option>
				{#each stock as a (a.id)}
					<option value={a.id}>{a.name} ({a.qty})</option>
				{/each}
			</Select>
		{/if}
		<Button
			size="sm"
			type="button"
			aria-label="Reload {weapon.name}"
			disabled={busy}
			onclick={() =>
				send({ type: 'reloadWeapon', id: weapon.id, ...(choice ? { gearId: choice } : {}) })}
		>
			Reload
		</Button>
		{#if clip?.ammo}
			<Button
				size="sm"
				variant="ghost"
				type="button"
				aria-label="Unload {weapon.name}"
				disabled={busy}
				onclick={() => send({ type: 'unloadWeapon', id: weapon.id })}
			>
				Unload
			</Button>
		{/if}
	</div>
</div>
