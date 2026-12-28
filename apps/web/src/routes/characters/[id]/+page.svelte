<script lang="ts">
	import { onMount } from 'svelte';
	import { deserialize } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import DicesIcon from '@lucide/svelte/icons/dices';
	import MoreIcon from '@lucide/svelte/icons/ellipsis';
	import { gremlinsRating, sheetLimits } from '@chummer/engine';
	import DiceRoller from '#lib/components/sheet/dice-roller.svelte';
	import { setDiceRoller, type RollRequest } from '#lib/components/sheet/dice-context.ts';
	import { characterStamp } from '#lib/campaign-dates.ts';
	import DuesPrompt from '#lib/components/campaigns/dues-prompt.svelte';
	import TurnOrder from '#lib/components/campaigns/turn-order.svelte';
	import ChangeNotice from '#lib/components/build/change-notice.svelte';
	import { watchChanges } from '#lib/components/live.ts';
	import BalanceLinks from '#lib/components/sheet/balance-links.svelte';
	import ManageSheet from '#lib/components/sheet/manage-sheet.svelte';
	import { SheetActions, setSheetActions } from '#lib/components/sheet/sheet-actions.svelte.ts';
	import SheetView from '#lib/components/sheet/sheet-view.svelte';
	import { Alert, Button } from '#lib/components/ui/index.ts';
	import { buildMethodLabel } from '#lib/build-methods.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const mainPortrait = $derived(data.portraits.find((p) => p.main));
	const c = $derived(data.character);
	const s = $derived(data.sheet);
	let managing = $state(false);
	const actions = new SheetActions({
		characterId: () => c.id,
		version: () => c.version,
		sheet: () => s,
		refresh: refreshAll
	});
	setSheetActions(() => actions);
	onMount(() =>
		watchChanges({
			url: () => `/api/characters/${c.id}/version`,
			shown: () => characterStamp(c.version, data.time?.stamp ?? ''),
			busy: () => actions.busy,
			refresh: async () => {
				await refreshAll();
				// Undo takes back the latest change, which is now someone else's.
				actions.notice = null;
			}
		})
	);
	let rolling = $state(false);
	let request = $state.raw<RollRequest>({ dice: 1, label: '' });
	const openRoller = (r: RollRequest) => {
		request = r;
		rolling = true;
	};
	setDiceRoller(openRoller);
	const edge = $derived(s.attributes.find((a) => a.abbrev === 'EDG')?.totalValue ?? 0);
	const edgeLeft = $derived(Math.max(0, edge - s.condition.edge));
	/** Spend a point of Edge the way the tracker on the sheet does. */
	async function spendEdge(): Promise<boolean> {
		const body = new FormData();
		body.set('track', 'edge');
		body.set('from', String(s.condition.edge));
		body.set('value', String(s.condition.edge + 1));
		const res = await fetch('?/damage', {
			method: 'POST',
			body,
			headers: { 'x-sveltekit-action': 'true' }
		}).catch(() => null);
		if (!res || deserialize(await res.text()).type !== 'success') return false;
		await refreshAll();
		return true;
	}
</script>

<svelte:head><title>{c.name} · Chummer Web</title></svelte:head>

<div class="space-y-4">
	<div>
		{#if c.campaign && (c.player || c.campaign.npc)}
			<a
				href="/campaigns/{c.campaign.id}/gm"
				class="text-sm text-muted-foreground hover:underline"
				data-testid="back-to-campaign"
			>
				← GM screen
			</a>
		{:else}
			<a href="/characters" class="text-sm text-muted-foreground hover:underline">← Characters</a>
		{/if}
		<div class="mt-1 lg:flex lg:items-center lg:justify-between lg:gap-6">
			<div class="flex min-w-0 items-center gap-3">
				{#if mainPortrait}
					<img
						src="/characters/{c.id}/portraits/{mainPortrait.id}"
						alt="Portrait of {c.name}"
						class="size-16 shrink-0 rounded-lg border object-cover"
						data-testid="main-portrait"
					/>
				{/if}
				<div class="min-w-0 flex-1">
					<h1 class="text-2xl font-semibold" data-testid="character-name">{c.name}</h1>
					<p class="text-muted-foreground">
						{s.metatype}{s.metavariant ? ` (${s.metavariant})` : ''} · {c.career
							? 'Career'
							: 'Creation'}
						· {buildMethodLabel(c.buildMethod)}
						{#if s.alias && s.alias !== c.name}· “{s.alias}”{/if}
					</p>
					{#if c.player || c.campaign}
						<p class="text-sm text-muted-foreground" data-testid="played-in">
							{#if c.player && !c.campaign?.npc}Played by {c.player}{/if}
							{#if c.campaign && (c.campaign.npc || !c.player)}
								{c.campaign.npc ? 'NPC in' : 'In'}
								<a class="underline underline-offset-2" href="/campaigns/{c.campaign.id}">
									{c.campaign.name}
								</a>
							{/if}
						</p>
					{/if}
					{#if c.career}
						<BalanceLinks sheet={s} editBase="/characters/{c.id}" />
					{/if}
				</div>
				<Button
					variant="outline"
					type="button"
					class="self-start"
					aria-haspopup="dialog"
					title="Share, ruleset, export, duplicate, portraits, delete"
					onclick={() => (managing = true)}
				>
					<MoreIcon class="size-4" aria-hidden="true" /> More
				</Button>
			</div>
			<div class="mt-2 flex flex-wrap gap-2 lg:mt-0 lg:shrink-0">
				{#if !c.career}
					<Button variant="outline" href="/characters/{c.id}/build?tab=finish">
						Move to career mode
					</Button>
				{/if}
				<Button variant="outline" type="button" onclick={() => openRoller({ dice: 1, label: '' })}>
					<DicesIcon class="size-4" /> Roll dice
				</Button>
			</div>
		</div>
		{#if !c.career}
			<p class="mt-2 text-sm text-muted-foreground">
				This character is still in creation. The karma and nuyen logs start in career mode.
			</p>
		{/if}
	</div>
	{#if data.turns && c.campaign}
		{#key c.campaign.id}
			<TurnOrder
				campaignId={c.campaign.id}
				turns={data.turns}
				characterId={c.id}
				busy={() => actions.busy}
			/>
		{/key}
	{/if}
	{#if c.typedNumbers}
		<Alert variant="info">
			{c.typedNumbers === 'quick'
				? 'This NPC has typed-in stats instead of a full sheet.'
				: 'Some totals here were typed in for this NPC.'}
			{#if c.campaign?.npc}Change them with <strong>Stats</strong> on the GM screen.{/if}
		</Alert>
	{/if}
	{#key c.id}<DuesPrompt characterId={c.id} time={data.time} />{/key}
	{#if !c.ruleset}
		<Alert>
			The ruleset of this character was deleted, so most totals are missing.
			<a class="font-medium underline" href="/characters/{c.id}/ruleset">Pick another ruleset</a>
		</Alert>
	{/if}

	<SheetView
		sheet={s}
		info={data.info}
		descriptions={data.descriptions}
		editable
		editBase="/characters/{c.id}"
		history={{ characterId: c.id, version: c.version, inCampaign: !!c.campaign && !c.campaign.npc }}
	/>
	<DiceRoller
		bind:open={rolling}
		{request}
		limits={sheetLimits(s.derived, !!s.magic && s.magic.kind !== 'Technomancer')}
		gremlins={gremlinsRating(s)}
		{edge}
		{edgeLeft}
		onspendedge={spendEdge}
	/>
	<ChangeNotice editor={actions} />

	<ManageSheet bind:open={managing} {data} {form} />
</div>
