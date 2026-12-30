// SPDX-License-Identifier: GPL-3.0-or-later
// Spending a point of Edge from the dice roller, the way the Edge trackers do. The sheet and the GM
// screen both have the `damage` action.
import { deserialize } from '$app/forms';
import { refreshAll } from '$app/navigation';

/** Resolves to whether it was saved. The GM screen says whose Edge it is, and pages
 * without the action give the address of one that has it. */
export async function spendEdge(spent: number, characterId?: string, page = ''): Promise<boolean> {
	const body = new FormData();
	body.set('track', 'edge');
	body.set('from', String(spent));
	body.set('value', String(spent + 1));
	if (characterId) body.set('characterId', characterId);
	const res = await fetch(`${page}?/damage`, {
		method: 'POST',
		body,
		headers: { 'x-sveltekit-action': 'true' }
	}).catch(() => null);
	if (!res || deserialize(await res.text()).type !== 'success') return false;
	await refreshAll();
	return true;
}
