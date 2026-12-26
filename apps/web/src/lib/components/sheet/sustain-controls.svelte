<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Start sustaining a spell or complex form from its row on the sheet. -->
<script lang="ts">
	import Stepper from '../build/stepper.svelte';
	import { Button } from '#lib/components/ui/index.ts';
	import type { SheetActions } from './sheet-actions.svelte.ts';

	let {
		actions,
		kind,
		id,
		name
	}: {
		actions: SheetActions;
		kind: 'Spell' | 'ComplexForm';
		id: string;
		name: string;
	} = $props();
	const strength = $derived(kind === 'Spell' ? 'Force' : 'Level');
	let force = $state(1);
</script>

<div class="mt-2 flex flex-wrap items-center gap-2">
	<span aria-hidden="true">{strength}</span>
	<Stepper
		label="{strength} of {name}"
		value={force}
		min={1}
		max={30}
		onchange={(v: number) => (force = v)}
	/>
	<Button
		size="sm"
		variant="outline"
		type="button"
		aria-label="Sustain {name}"
		disabled={actions.busy}
		onclick={() => void actions.send({ type: 'sustain', kind, objectId: id, force })}
	>
		Sustain
	</Button>
</div>
