// SPDX-License-Identifier: GPL-3.0-or-later
// The open sheets of this tab and their history entry. See panel-history.ts.
import { pushState } from '$app/navigation';
import { page } from '$app/state';
import { createPanelHistory } from './panel-history.ts';

export const panels = createPanelHistory({
	push: () => void pushState('', { ...page.state, panel: true }),
	back: () => history.back(),
	marked: () => !!page.state.panel,
	later: (fn) => void setTimeout(fn)
});
