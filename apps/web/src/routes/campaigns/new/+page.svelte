<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<script lang="ts">
	import CampaignForm from '#lib/components/campaigns/campaign-form.svelte';
	import { Card } from '#lib/components/ui/index.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>New campaign · Chummer Web</title></svelte:head>

<div class="mx-auto max-w-2xl space-y-4">
	<div>
		<a href="/campaigns" class="text-sm text-muted-foreground hover:underline">← Campaigns</a>
		<h1 class="mt-1 text-2xl font-semibold">New campaign</h1>
		<p class="mt-1 text-muted-foreground">
			You will be its GM: you can open and edit every character that joins.
		</p>
	</div>
	<Card>
		<CampaignForm submit="Start campaign" rulesets={data.rulesets} message={form?.message} />
	</Card>
</div>
