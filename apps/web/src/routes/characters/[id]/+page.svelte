<script lang="ts">
	import Portrait from '#lib/components/portrait.svelte';
	import { onMount } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import DicesIcon from '@lucide/svelte/icons/dices';
	import MoreIcon from '@lucide/svelte/icons/ellipsis';
	import { gremlinsRating, sheetLimits } from '@chummer/engine';
	import DiceRoller from '#lib/components/sheet/dice-roller.svelte';
	import { spendEdge } from '#lib/components/sheet/spend-edge.ts';
	import { setDiceRoller, type RollRequest } from '#lib/components/sheet/dice-context.ts';
	import { characterStamp } from '#lib/campaign-dates.ts';
	import ArrivedNotice from '#lib/components/campaigns/arrived-notice.svelte';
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
			url: () => `/api/characters/${c.id}/version?sheet`,
			shown: () => characterStamp(c.version, data.time?.stamp ?? '', data.overwatch),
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
		<div class="mt-1 flex min-w-0 items-center gap-3">
			{#if mainPortrait}
				<Portrait
					name={c.name}
					src="/characters/{c.id}/portraits/{mainPortrait.id}"
					alt="Portrait of {c.name}"
					class="size-16 rounded-lg"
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
			<!-- Icons alone on a phone, where the name needs the room. -->
			<div class="flex shrink-0 gap-2 self-start lg:self-center">
				<Button
					variant="outline"
					type="button"
					class="max-sm:size-10 max-sm:p-0"
					onclick={() => openRoller({ dice: 1, label: '' })}
				>
					<DicesIcon class="size-4" aria-hidden="true" />
					<span class="max-sm:sr-only">Roll dice</span>
				</Button>
				<Button
					variant="outline"
					type="button"
					class="max-sm:size-10 max-sm:p-0"
					aria-haspopup="dialog"
					title="Share, ruleset, export, duplicate, portraits, delete"
					onclick={() => (managing = true)}
				>
					<MoreIcon class="size-4" aria-hidden="true" /> <span class="max-sm:sr-only">More</span>
				</Button>
			</div>
		</div>
		{#if !c.career}
			<div class="mt-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
				<p class="text-sm text-muted-foreground">
					This character is still in creation. The karma and nuyen logs start in career mode.
				</p>
				<Button size="sm" variant="outline" href="/characters/{c.id}/build?tab=finish">
					Move to career mode
				</Button>
			</div>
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
	{#if data.time?.arrived.length}
		<ArrivedNotice names={data.time.arrived} href="/characters/{c.id}/career?tab=gear&from=gear" />
	{/if}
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
		overwatch={data.overwatch}
		editBase="/characters/{c.id}"
		notes={data.notes ? { characterId: c.id, items: data.notes } : undefined}
		history={{ characterId: c.id, version: c.version, inCampaign: !!c.campaign && !c.campaign.npc }}
	/>
	<DiceRoller
		bind:open={rolling}
		{request}
		limits={sheetLimits(s.derived, !!s.magic && s.magic.kind !== 'Technomancer')}
		gremlins={gremlinsRating(s)}
		{edge}
		{edgeLeft}
		onspendedge={() => spendEdge(s.condition.edge)}
	/>
	<ChangeNotice editor={actions} />

	<ManageSheet bind:open={managing} {data} {form} />
</div>
