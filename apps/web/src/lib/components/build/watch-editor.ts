// SPDX-License-Identifier: GPL-3.0-or-later
import { refreshAll } from '$app/navigation';
import { watchChanges } from '../live.ts';
import type { Editor } from './editor.svelte.ts';

/** Keep an open editor up to date with changes made elsewhere. Returns how to stop. */
export const watchEditor = (editor: Editor) =>
	watchChanges({
		url: () => `/api/characters/${editor.id}/version`,
		shown: () => String(editor.version),
		busy: () => editor.busy,
		refresh: refreshAll
	});
