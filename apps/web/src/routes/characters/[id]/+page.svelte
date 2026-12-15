<script lang="ts">
	import { Button, Card } from '#lib/components/ui/index.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const c = $derived(data.character);
	const imp = $derived(data.importInfo);
	const KIND_LABELS: Record<string, string> = {
		quality: 'Quality',
		lifestyleQuality: 'Lifestyle quality',
		armorMod: 'Armor mod',
		vehicleMod: 'Vehicle mod',
		weaponMount: 'Weapon mount',
		accessory: 'Weapon accessory',
		mentorSpirit: 'Mentor spirit',
		critterPower: 'Critter power',
		complexForm: 'Complex form',
		aiProgram: 'Program',
		martialArt: 'Martial art',
		knowledgeSkill: 'Knowledge skill',
		drugComponent: 'Drug component'
	};
	const kindLabel = (k: string) => KIND_LABELS[k] ?? k.charAt(0).toUpperCase() + k.slice(1);
	const itemCount = $derived(imp ? Object.values(imp.report.counts).reduce((a, b) => a + b, 0) : 0);
</script>

<svelte:head><title>{c.name} · Chummer Web</title></svelte:head>

<div class="space-y-6">
	<div>
		<a href="/characters" class="text-sm text-muted-foreground hover:underline">← Characters</a>
		<h1 class="mt-1 text-2xl font-semibold">{c.name}</h1>
		<p class="text-muted-foreground">
			{c.metatype} · {c.career ? 'Career' : 'Creation'} · {c.buildMethod}
			{#if c.concept}· {c.concept}{/if}
		</p>
	</div>

	<Card>
		<p class="text-sm text-muted-foreground">
			The full character sheet is on its way. For now, here is what came across from Chummer.
		</p>
	</Card>

	{#if imp}
		<section class="space-y-3" data-testid="import-report">
			<h2 class="text-lg font-semibold">Import report</h2>
			<Card class="space-y-3 text-sm">
				<p>
					Imported from <span class="font-medium">{imp.fileName}</span>
					{#if imp.appVersion}(saved by Chummer {imp.appVersion}){/if}. {itemCount} items read.
				</p>
				{#if imp.report.unmatched.length}
					<div>
						<p class="font-medium">Not in the ruleset ({imp.report.unmatched.length})</p>
						<p class="text-muted-foreground">
							These were kept exactly as saved, but the app has no rules data for them.
						</p>
						<ul class="mt-1 list-disc pl-5">
							{#each imp.report.unmatched as u, i (i)}
								<li>{kindLabel(u.kind)}: {u.name}{u.source ? ` (${u.source})` : ''}</li>
							{/each}
						</ul>
					</div>
				{:else}
					<p>Every item matched the ruleset.</p>
				{/if}
				{#if imp.report.missingBooks.length}
					<p>
						<span class="font-medium">Books not in the ruleset:</span>
						{imp.report.missingBooks.join(', ')}
					</p>
				{/if}
				{#if imp.report.customData.length}
					<p>
						<span class="font-medium">Made with custom data:</span>
						{imp.report.customData.join(', ')}
					</p>
				{/if}
				{#if imp.report.upgrades.changes.length || imp.report.upgrades.needsChoice.length}
					<div>
						<p class="font-medium">Updated from an older Chummer version</p>
						<ul class="mt-1 list-disc pl-5">
							{#each imp.report.upgrades.changes as ch, i (i)}<li>{ch}</li>{/each}
							{#each imp.report.upgrades.needsChoice as ch, i (i)}<li>
									Needs a choice: {ch}
								</li>{/each}
						</ul>
					</div>
				{/if}
				<p class="text-muted-foreground">
					Rules engine check: {imp.report.improvements.matched} of {imp.report.improvements.saved}
					effects from items match what Chummer worked out.
				</p>
			</Card>
		</section>
	{/if}

	{#if c.mine}
		<form method="POST" action="?/delete">
			<Button
				type="submit"
				variant="destructive"
				onclick={(e: MouseEvent) => {
					if (!confirm(`Delete ${c.name}? This cannot be undone.`)) e.preventDefault();
				}}
			>
				Delete character
			</Button>
		</form>
	{/if}
</div>
