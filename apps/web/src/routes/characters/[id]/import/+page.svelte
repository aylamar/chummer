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
	const totals = $derived(imp?.report.totals ?? null);
	const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 3 });
	let copied = $state(false);
	/** Plain text of the check, for pasting into a bug report. */
	function reportText(): string {
		if (!imp || !totals) return '';
		return [
			`Import totals check: ${imp.fileName}` +
				(imp.appVersion ? ` (saved by Chummer ${imp.appVersion})` : ''),
			`${totals.compared - totals.differences.length} of ${totals.compared} totals match.`,
			...totals.differences.map(
				(d) => `- ${d.label}: Chummer Web ${fmt(d.engine)}, Chummer ${fmt(d.chummer)}`
			)
		].join('\n');
	}
	async function copyReport() {
		await navigator.clipboard.writeText(reportText());
		copied = true;
	}
</script>

<svelte:head><title>Import report · {c.name} · Chummer Web</title></svelte:head>

<div class="space-y-6">
	<div>
		<a href="/characters/{c.id}" class="text-sm text-muted-foreground hover:underline">
			← {c.name}
		</a>
		<h1 class="mt-1 text-2xl font-semibold">Import report</h1>
	</div>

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
		{#if totals}
			<section class="space-y-3" data-testid="totals-check">
				<h2 class="text-lg font-semibold">Totals check</h2>
				<Card class="space-y-3 text-sm">
					<p>
						{totals.compared - totals.differences.length} of {totals.compared} totals match what Chummer
						saved in the file.
					</p>
					{#if totals.differences.length}
						<p class="text-muted-foreground">
							These were worked out differently when the character was imported. A file saved by an
							older Chummer version can differ where the rules data has changed since.
						</p>
						<div class="overflow-x-auto">
							<table class="w-full text-left">
								<thead class="text-muted-foreground">
									<tr>
										<th class="py-1 pr-3 font-medium">Total</th>
										<th class="py-1 pr-3 text-right font-medium">Chummer Web</th>
										<th class="py-1 text-right font-medium">Chummer</th>
									</tr>
								</thead>
								<tbody>
									{#each totals.differences as d (d.label)}
										<tr class="border-t">
											<td class="py-1 pr-3">{d.label}</td>
											<td class="py-1 pr-3 text-right tabular-nums">{fmt(d.engine)}</td>
											<td class="py-1 text-right tabular-nums">{fmt(d.chummer)}</td>
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
						<div class="flex flex-wrap items-center gap-3">
							<Button variant="outline" onclick={copyReport}>Copy for a bug report</Button>
							{#if copied}<span class="text-muted-foreground" role="status">Copied.</span>{/if}
						</div>
					{/if}
				</Card>
			</section>
		{/if}
	{/if}

	{#if !imp}
		<p class="text-muted-foreground">This character was not imported from a file.</p>
	{/if}
</div>
