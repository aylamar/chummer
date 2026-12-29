<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	Pick something to learn for karma. A tapped record shows what it costs and what is left before it
	is learned, as buying gear does. In a campaign with training, the offer to train does that.
-->
<script lang="ts">
	import type { AnyCommand } from '@chummer/engine';
	import { isTrainable } from '#lib/rules/training.ts';
	import type { Editor, PickedRecord } from '../build/editor.svelte.ts';
	import RecordPicker from '../build/record-picker.svelte';
	import LearnPanel from './learn-panel.svelte';

	let {
		editor,
		open = $bindable(false),
		title,
		kind,
		parentId = undefined,
		verb = () => 'Learn',
		several = false,
		asks = false,
		command
	}: {
		editor: Editor;
		open?: boolean;
		title: string;
		kind: string;
		/** What it is learned for: a martial art or an initiation grade. */
		parentId?: string;
		/** The button's verb, such as "Take" for a quality. */
		verb?: (r: PickedRecord) => string;
		several?: boolean;
		/** Whether the command takes the choice a record's bonus asks for. */
		asks?: boolean;
		command: (r: Pick<PickedRecord, 'id' | 'name'>, extra?: string) => AnyCommand;
	} = $props();
	const trains = $derived(!!editor.trainer && isTrainable(command({ id: '', name: '' })));
</script>

{#snippet last(record: PickedRecord, { back, done }: { back: () => void; done: () => void })}
	<LearnPanel
		{editor}
		{record}
		prompt={asks ? record.prompt : undefined}
		verb={verb(record)}
		onback={back}
		onlearn={async (extra: string) => {
			const ok = await editor.send([command(record, extra || undefined)]);
			if (ok) done();
			return ok;
		}}
	/>
{/snippet}

<RecordPicker
	bind:open
	{title}
	characterId={editor.id}
	{kind}
	{parentId}
	{several}
	description="{editor.career?.balances.karma ?? 0} karma left"
	error={editor.error}
	panel={trains ? undefined : last}
	onpick={(r: PickedRecord) => editor.send([command(r)])}
/>
