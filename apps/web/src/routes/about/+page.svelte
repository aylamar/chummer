<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Credit to Chummer5a, the licence notice and the source code. Public, like shared sheets. -->
<script lang="ts">
	import { Button, Card } from '#lib/components/ui/index.ts';
	import {
		CHUMMER5A_CONTRIBUTORS_URL,
		CHUMMER5A_SUPPORT_URL,
		CHUMMER5A_URL,
		SOURCE_URL
	} from '#lib/about.ts';

	const link = 'text-primary underline underline-offset-2';
</script>

<svelte:head><title>About · Chummer Web</title></svelte:head>

<div class="mx-auto max-w-2xl space-y-4">
	<div class="space-y-1">
		<h1 class="text-2xl font-semibold">About Chummer Web</h1>
		<p class="text-muted-foreground">
			A self-hosted Shadowrun 5e character manager for phones and desktops.
		</p>
	</div>

	<Card class="space-y-3">
		<h2 class="text-lg font-semibold">Built on Chummer5a</h2>
		<p>
			Chummer Web is heavily based on <a class={link} href={CHUMMER5A_URL}>Chummer5a</a>, the
			desktop character manager, and would not exist without
			<a class={link} href={CHUMMER5A_CONTRIBUTORS_URL}>everyone who has contributed to it</a>.
			Chummer5a itself continues the original Chummer by Keith Rudolph and Adam Schmidt.
		</p>
		<p>
			Much of the rules engine here is a modified port of Chummer5a's code. The rules data format
			and the .chum5 character format are theirs too.
		</p>
		<p class="text-sm text-muted-foreground">
			Chummer Web is a separate project that the Chummer5a team does not maintain, so please don't
			report its problems to them.
		</p>
		<Button variant="outline" href={CHUMMER5A_SUPPORT_URL}>Support the Chummer5a team</Button>
	</Card>

	<Card class="space-y-3">
		<h2 class="text-lg font-semibold">Licence and source code</h2>
		<p>
			Copyright © 2026 the Chummer Web contributors. Parts ported from Chummer5a are copyright of
			its contributors.
		</p>
		<p>
			Chummer Web is free software. You can redistribute it and change it under the terms of the GNU
			General Public License, version 3 or any later version. It comes with no warranty, to the
			extent the law allows.
		</p>
		<div class="flex flex-wrap gap-2">
			<Button href={SOURCE_URL}>Get the source code</Button>
			<Button variant="outline" href="/about/licence" data-sveltekit-reload>
				Read the licence
			</Button>
		</div>
	</Card>
</div>
