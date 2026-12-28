// SPDX-License-Identifier: GPL-3.0-or-later
import { characterStamp } from '#lib/campaign-dates.ts';
import { refreshAll } from '$app/navigation';
import { watchChanges } from '../live.ts';
import type { Editor } from './editor.svelte.ts';

/**
 * Keep an open editor up to date with changes made elsewhere, also to its time in a campaign (the
 * stamp of characterTime, empty outside one). Returns how to stop.
 */
export const watchEditor = (editor: Editor, time: () => string) =>
	watchChanges({
		url: () => `/api/characters/${editor.id}/version`,
		shown: () => characterStamp(editor.version, time()),
		busy: () => editor.busy,
		refresh: refreshAll
	});
