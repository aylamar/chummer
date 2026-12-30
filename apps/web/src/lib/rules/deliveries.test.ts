// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it } from 'vitest';
import type { Character } from '@chummer/engine';
import { deliveriesOf } from './deliveries.ts';

it('names an order with its parts, and knows whether it has arrived', () => {
	const wish = (id: string, name: string, more = {}) => ({
		...{ id, name, kind: 'gear', sourceId: '', planned: true },
		...more
	});
	const orders: Character['orders'] = [
		{
			id: 'a',
			name: 'Doberman',
			arrives: '2077-05-03',
			wishes: [wish('a', 'Doberman'), wish('b', 'Handling', { rating: 2 })]
		},
		{ id: 'c', name: 'Ammo', arrives: '2077-05-04', wishes: [wish('c', 'Ammo', { qty: 20 })] }
	];
	expect(deliveriesOf({ orders }, '2077-05-03')).toEqual([
		{ id: 'a', name: 'Doberman', parts: ['Handling R2'], arrives: '2077-05-03', arrived: true },
		{ id: 'c', name: 'Ammo ×20', parts: [], arrives: '2077-05-04', arrived: false }
	]);
	// Outside a campaign there is no day.
	expect(deliveriesOf({ orders }, '').map((d) => d.arrived)).toEqual([false, false]);
});
