<script lang="ts">
	import { enhance } from '$app/forms';
	import {
		Alert,
		Button,
		Card,
		Field,
		Sheet,
		Select,
		confirmFirst
	} from '#lib/components/ui/index.ts';
	import { FormState } from '#lib/components/form-state.svelte.ts';
	import type { SettingsDraft } from '#lib/server/rules/settings-import.ts';
	import { shortDate } from '#lib/format-date.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let uploading = $state(false);

	type RS = (typeof data.rulesets)[number];
	let editing = $state<RS | 'new' | null>(null);
	/** A settings file that was just read, filling in the editor. */
	let draft = $state<SettingsDraft | null>(null);
	const editingRs = $derived(editing && editing !== 'new' ? editing : null);
	/** What the editor starts with: the file's choices, or the ruleset's. */
	const initial = $derived(draft ?? editingRs);
	/** Books to offer, with any enabled ones the base data lacks (from custom data). */
	const bookChoices = $derived([
		...data.books,
		...(initial?.enabledBooks ?? [])
			.filter((code) => !data.books.some((b) => b.code === code))
			.map((code) => ({ code, name: 'Other book' }))
	]);
	let reading = $state(false);
	let selectedCustom = $state<string[]>([]);
	let reportFor = $state<RS | null>(null);

	/** The ruleset to delete that characters or campaigns use. */
	let deleting = $state<RS | null>(null);
	const others = $derived(data.rulesets.filter((r) => r.id !== deleting?.id));
	const count = (n: number, one: string) => (n === 1 ? `1 ${one}` : `${n} ${one}s`);
	/** Who uses a ruleset, such as "3 characters and 1 campaign", or ''. */
	const inUse = ({ users }: RS) =>
		[
			users.characters && count(users.characters, 'character'),
			users.campaigns && count(users.campaigns, 'campaign')
		]
			.filter(Boolean)
			.join(' and ');
	/** Where its characters go; '' leaves them without a ruleset. */
	let moveTo = $state('');
	function openDelete(r: RS) {
		deleting = r;
		remove.problem = '';
		moveTo = (others.find((o) => o.isDefault) ?? others[0])?.id ?? '';
	}
	const remove = new FormState({ done: () => (deleting = null) });

	const basePacks = $derived(data.packs.filter((p) => p.kind === 'base'));
	const customPacks = $derived(data.packs.filter((p) => p.kind === 'custom'));
	const packName = (id: string) => data.packs.find((p) => p.id === id)?.name ?? 'missing pack';

	function openEditor(rs: RS | 'new') {
		draft = null;
		editing = rs;
		selectedCustom = rs === 'new' ? [] : [...rs.customPackIds];
	}
	function openDraft(d: SettingsDraft) {
		draft = d;
		editing = data.rulesets.find((r) => r.id === d.rulesetId) ?? 'new';
		selectedCustom = [...d.customPackIds];
	}
	function move(id: string, by: number) {
		const i = selectedCustom.indexOf(id);
		const j = i + by;
		if (i < 0 || j < 0 || j >= selectedCustom.length) return;
		const next = [...selectedCustom];
		[next[i], next[j]] = [next[j], next[i]];
		selectedCustom = next;
	}
	function toggle(id: string, on: boolean) {
		selectedCustom = on ? [...selectedCustom, id] : selectedCustom.filter((x) => x !== id);
	}
</script>

<svelte:head><title>Rules data · Admin · Chummer Web</title></svelte:head>

<section class="space-y-6">
	{#if form?.message}
		<Alert variant={form.ok ? 'success' : 'error'}>{form.message}</Alert>
	{/if}

	<div class="space-y-3">
		<h1 class="text-2xl font-semibold">Rules data</h1>
		<p class="text-sm text-muted-foreground">
			Upload a zip of Chummer's <code>data</code> folder (the base data), and optionally custom data
			folders from Chummer's <code>customdata</code> folder. Then build a ruleset from them.
		</p>
		<Card>
			<form
				method="POST"
				action="?/upload"
				enctype="multipart/form-data"
				class="flex flex-col gap-3 sm:flex-row sm:items-end"
				use:enhance={() => {
					uploading = true;
					return async ({ update }) => {
						await update();
						uploading = false;
					};
				}}
			>
				<label class="flex-1 space-y-1.5 text-sm font-medium">
					<span>Zip file</span>
					<input
						type="file"
						name="file"
						accept=".zip,application/zip"
						required
						class="block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-muted file:px-3 file:py-2 file:text-foreground"
					/>
				</label>
				<Button type="submit" disabled={uploading}>{uploading ? 'Uploading…' : 'Upload'}</Button>
			</form>
		</Card>
	</div>

	<div class="space-y-2">
		<h2 class="text-lg font-semibold">Data packs</h2>
		<ul class="divide-y rounded-xl border bg-card" data-testid="pack-list">
			{#each data.packs as p (p.id)}
				<li class="flex items-start gap-3 p-3">
					<div class="min-w-0 flex-1">
						<p class="font-medium">
							{p.name}
							<span class="ml-1 rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
								{p.kind === 'base' ? 'base data' : 'custom'}
							</span>
						</p>
						{#if p.description}<p class="text-sm text-muted-foreground">{p.description}</p>{/if}
						<p class="text-xs text-muted-foreground">
							{p.fileCount} files{p.version ? ` · version ${p.version}` : ''} · uploaded {shortDate(
								p.uploadedAt
							)}
						</p>
					</div>
					<form method="POST" action="?/deletePack" use:enhance>
						<input type="hidden" name="id" value={p.id} />
						<Button
							size="sm"
							variant="ghost"
							type="submit"
							aria-label="Delete the data pack {p.name}"
							{...confirmFirst({
								title: `Delete the data pack ${p.name}?`,
								text: 'You can upload it again. A pack that a ruleset uses is not deleted.',
								action: 'Delete data pack'
							})}
						>
							Delete
						</Button>
					</form>
				</li>
			{:else}
				<li class="p-3 text-sm text-muted-foreground">No data uploaded yet.</li>
			{/each}
		</ul>
	</div>

	<div class="space-y-2">
		<div class="flex items-center justify-between">
			<h2 class="text-lg font-semibold">Rulesets</h2>
			<Button
				size="sm"
				onclick={() => openEditor('new')}
				blocked={!basePacks.length && 'Upload the Chummer data first'}
			>
				New ruleset
			</Button>
		</div>
		{#if basePacks.length}
			<Card>
				<form
					method="POST"
					action="?/readSettings"
					enctype="multipart/form-data"
					class="flex flex-col gap-3 sm:flex-row sm:items-end"
					use:enhance={() => {
						reading = true;
						return async ({ result, update }) => {
							await update();
							reading = false;
							if (result.type === 'success' && result.data?.draft)
								openDraft(result.data.draft as SettingsDraft);
						};
					}}
				>
					<label class="min-w-0 flex-1 space-y-1.5 text-sm font-medium">
						<span>Import a Chummer settings file</span>
						<input
							type="file"
							name="settings"
							accept=".xml,text/xml,application/xml"
							required
							class="block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-muted file:px-3 file:py-2 file:text-foreground"
						/>
						<span class="block text-xs font-normal text-muted-foreground">
							An .xml file from Chummer's <code>settings</code> folder. You can check it before saving.
						</span>
					</label>
					<Button type="submit" variant="outline" disabled={reading}>
						{reading ? 'Reading…' : 'Import settings'}
					</Button>
				</form>
			</Card>
		{/if}
		<ul class="divide-y rounded-xl border bg-card" data-testid="ruleset-list">
			{#each data.rulesets as r (r.id)}
				<li class="space-y-2 p-3">
					<div class="flex flex-wrap items-center gap-2">
						<p class="flex-1 basis-40 font-medium">
							{r.name}
							{#if r.isDefault}<span
									class="ml-1 rounded bg-accent px-1.5 py-0.5 text-xs text-accent-foreground"
								>
									default
								</span>{/if}
						</p>
						<Button size="sm" variant="outline" onclick={() => openEditor(r)}>Edit</Button>
						{#if r.report}
							<Button size="sm" variant="outline" onclick={() => (reportFor = r)}>Report</Button>
						{/if}
						<form method="POST" action="?/compile" use:enhance>
							<input type="hidden" name="id" value={r.id} />
							<Button size="sm" variant="outline" type="submit">Compile</Button>
						</form>
						{#if inUse(r)}
							<Button
								size="sm"
								variant="ghost"
								aria-label="Delete the ruleset {r.name}"
								onclick={() => openDelete(r)}
							>
								Delete
							</Button>
						{:else}
							<form method="POST" action="?/deleteRuleset" use:enhance>
								<input type="hidden" name="id" value={r.id} />
								<Button
									size="sm"
									variant="ghost"
									type="submit"
									aria-label="Delete the ruleset {r.name}"
									{...confirmFirst({
										title: `Delete the ruleset ${r.name}?`,
										text: 'No character or campaign uses it. This cannot be undone.',
										action: 'Delete ruleset'
									})}
								>
									Delete
								</Button>
							</form>
						{/if}
					</div>
					<p class="text-xs text-muted-foreground">
						{packName(r.basePackId)}{#each r.customPackIds as c (c)}
							+ {packName(c)}{/each}
						· {r.enabledBooks.length ? `${r.enabledBooks.length} books` : 'all books'}
						· {r.defaultBuildMethod}
						{#if r.settingsFileName}· settings from {r.settingsFileName}{/if}
						{#if inUse(r)}· used by {inUse(r)}{/if}
						· {r.report ? `${r.report.records.toLocaleString()} records` : 'not compiled'}
					</p>
				</li>
			{:else}
				<li class="p-3 text-sm text-muted-foreground">
					{basePacks.length ? 'No rulesets yet.' : 'Upload base data first.'}
				</li>
			{/each}
		</ul>
	</div>
</section>

<Sheet
	open={editing !== null}
	title={editingRs ? `Edit ${editingRs.name}` : 'New ruleset'}
	onOpenChange={(o: boolean) => {
		if (!o) editing = null;
	}}
>
	{#if editing}
		<form
			method="POST"
			action="?/saveRuleset"
			class="space-y-4"
			use:enhance={() =>
				async ({ result, update }) => {
					await update();
					if (result.type === 'success') editing = null;
				}}
		>
			{#if editingRs}<input type="hidden" name="id" value={editingRs.id} />{/if}
			{#if draft}
				<input type="hidden" name="settingsFileName" value={draft.fileName} />
				<input type="hidden" name="settingsXml" value={draft.xml} />
				<Alert variant="info">
					{draft.rulesetId ? 'Updates this ruleset from' : 'Read from'}
					{draft.fileName}. Its karma costs, build limits and house rules are saved with the
					ruleset.
				</Alert>
				{#each [['Custom data that is not uploaded yet', draft.missingCustomData], ['Books that are not in the data', draft.unknownBooks], ['Changed options the app does not apply yet', draft.ignored.map((s) => `${s.option}: ${s.value} (Standard: ${s.standard})`)]] as [title, items] (title)}
					{#if items.length}
						<div class="text-sm">
							<h3 class="font-medium">{title}</h3>
							<ul class="mt-1 list-disc pl-5 break-words text-muted-foreground">
								{#each items as string[] as item (item)}<li>{item}</li>{/each}
							</ul>
						</div>
					{/if}
				{/each}
			{:else if editingRs?.settingsFileName}
				<label class="flex items-center gap-2 text-sm">
					<input type="checkbox" name="removeSettings" class="rounded" />
					Remove the settings from {editingRs.settingsFileName}
				</label>
			{/if}
			<Field label="Name" name="name" required value={initial?.name ?? 'Shadowrun 5'} />
			<label class="block space-y-1.5 text-sm font-medium">
				<span>Base data</span>
				<Select name="basePackId" class="w-full" required>
					{#each basePacks as p (p.id)}
						<option value={p.id} selected={initial?.basePackId === p.id}>{p.name}</option>
					{/each}
				</Select>
			</label>
			<label class="block space-y-1.5 text-sm font-medium">
				<span>Default build method</span>
				<Select name="defaultBuildMethod" class="w-full">
					{#each data.buildMethods as m (m)}
						<option value={m} selected={(initial?.defaultBuildMethod ?? 'Priority') === m}>
							{m}
						</option>
					{/each}
				</Select>
			</label>
			<label class="flex items-center gap-2 text-sm">
				<input
					type="checkbox"
					name="isDefault"
					class="rounded"
					checked={editingRs?.isDefault ?? false}
				/>
				Default ruleset for new characters
			</label>

			<fieldset class="space-y-2">
				<legend class="text-sm font-medium">Custom data, applied in this order</legend>
				{#each selectedCustom as id, i (id)}
					<div class="flex items-center gap-2 text-sm">
						<input type="hidden" name="customPackIds" value={id} />
						<span class="flex-1">{i + 1}. {packName(id)}</span>
						<Button size="sm" variant="ghost" onclick={() => move(id, -1)} aria-label="Move up">
							↑
						</Button>
						<Button size="sm" variant="ghost" onclick={() => move(id, 1)} aria-label="Move down">
							↓
						</Button>
					</div>
				{/each}
				{#each customPacks as p (p.id)}
					<label class="flex items-center gap-2 text-sm">
						<input
							type="checkbox"
							class="rounded"
							checked={selectedCustom.includes(p.id)}
							onchange={(e) => toggle(p.id, e.currentTarget.checked)}
						/>
						{p.name}
					</label>
				{:else}
					<p class="text-sm text-muted-foreground">No custom packs uploaded.</p>
				{/each}
			</fieldset>

			<fieldset class="space-y-2">
				<legend class="text-sm font-medium">Books (none ticked means all)</legend>
				<div class="grid max-h-64 grid-cols-1 gap-1 overflow-y-auto sm:grid-cols-2">
					{#each bookChoices as b (b.code)}
						<label class="flex items-center gap-2 text-sm">
							<input
								type="checkbox"
								name="books"
								value={b.code}
								class="rounded"
								checked={initial?.enabledBooks.includes(b.code) ?? false}
							/>
							<span class="truncate">
								{b.name} <span class="text-muted-foreground">({b.code})</span>
							</span>
						</label>
					{/each}
				</div>
			</fieldset>

			<Button type="submit" class="w-full">Save and compile</Button>
		</form>
	{/if}
</Sheet>

<Sheet
	open={deleting !== null}
	title={`Delete ${deleting?.name ?? ''}`}
	onOpenChange={(o: boolean) => {
		if (!o) deleting = null;
	}}
>
	{#if deleting}
		<form
			method="POST"
			action="?/deleteRuleset"
			class="space-y-4 text-sm"
			use:enhance={remove.submit}
		>
			{#if remove.problem}<Alert>{remove.problem}</Alert>{/if}
			<input type="hidden" name="id" value={deleting.id} />
			<p>Used by {inUse(deleting)}. Pick the ruleset that takes its place.</p>
			<label class="block space-y-1.5 font-medium">
				<span>Move to</span>
				<Select name="moveTo" class="w-full" bind:value={moveTo}>
					{#each others as r (r.id)}<option value={r.id}>{r.name}</option>{/each}
					<option value="">Do not move them</option>
				</Select>
			</label>
			<p class="text-muted-foreground">
				{#if moveTo}
					Characters keep their items, edits and logs. Their totals can change with the new rules.
				{:else}
					Characters lose most of their numbers until they are moved to another ruleset, and
					campaigns are open to every ruleset.
				{/if}
				Deleting a ruleset cannot be undone.
			</p>
			<Button type="submit" variant="destructive" class="w-full" disabled={remove.busy}>
				{remove.busy ? 'Working…' : moveTo ? 'Move and delete' : 'Delete without moving'}
			</Button>
		</form>
	{/if}
</Sheet>

<Sheet
	open={reportFor !== null}
	title={`Compile report: ${reportFor?.name ?? ''}`}
	onOpenChange={(o: boolean) => {
		if (!o) reportFor = null;
	}}
>
	{#if reportFor?.report}
		{@const rep = reportFor.report}
		<div class="space-y-4 text-sm">
			<p>{rep.records.toLocaleString()} records compiled.</p>
			{#each [['Parse errors', rep.parseErrors], ['Custom files that could not be read', rep.customParseErrors], ['Custom files with no matching data file', rep.orphans], ['Custom data operations that matched nothing', rep.unmatched], ['Changed settings the app does not apply yet', rep.ignoredSettings]] as [title, items] (title)}
				<div>
					<h3 class="font-medium">{title} ({(items as string[]).length})</h3>
					{#if (items as string[]).length}
						<ul
							class="mt-1 max-h-60 space-y-1 overflow-y-auto font-mono text-xs break-all text-muted-foreground"
						>
							{#each items as string[] as item, i (i)}<li>{item}</li>{/each}
						</ul>
					{/if}
				</div>
			{/each}
		</div>
	{/if}
</Sheet>
