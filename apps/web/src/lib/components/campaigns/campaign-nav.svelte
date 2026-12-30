<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- The pages of a campaign, the same on each of them. Players do not have the GM's. -->
<script lang="ts">
	import LinkRow from '../ui/link-row.svelte';

	let { id, manages }: { id: string; manages: boolean } = $props();
	const home = $derived(`/campaigns/${id}`);
	const links = $derived([
		{ href: home, label: 'Campaign' },
		...(manages ? [{ href: `${home}/gm`, label: 'GM screen' }] : []),
		{ href: `${home}/calendar`, label: 'Calendar' },
		{ href: `${home}/contacts`, label: 'Contacts' },
		...(manages ? [{ href: `${home}/time`, label: 'Downtime' }] : [])
	]);
</script>

<LinkRow {links} label="Pages of this campaign" />
