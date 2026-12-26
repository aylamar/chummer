// SPDX-License-Identifier: GPL-3.0-or-later
import type { Character } from '@chummer/engine';
import { describe, expect, it } from 'vitest';
import { UndoStore } from './undo.ts';

const doc = (name: string) => ({ identity: { name } }) as Character;

describe('UndoStore', () => {
	it('gives back the document only for the version that replaced it', () => {
		const store = new UndoStore();
		store.remember('a', 2, doc('one'));
		expect(store.before('a', 2)).toEqual(doc('one'));
		expect(store.before('a', 3)).toBeUndefined();
		store.forget('a');
		expect(store.before('a', 2)).toBeUndefined();
	});

	it('drops the character edited longest ago when full', () => {
		const store = new UndoStore(2);
		store.remember('a', 1, doc('a'));
		store.remember('b', 1, doc('b'));
		store.remember('a', 2, doc('a2'));
		store.remember('c', 1, doc('c'));
		expect(store.before('b', 1)).toBeUndefined();
		expect(store.before('a', 2)).toEqual(doc('a2'));
	});
});
