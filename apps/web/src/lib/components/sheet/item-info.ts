// SPDX-License-Identifier: GPL-3.0-or-later
// Lets any item on the sheet open what is known about it. The sheet view holds the open item.
import { getContext, setContext } from 'svelte';
import type { ItemInfo } from '@chummer/engine';

const KEY = Symbol('item-info');

export interface ItemInfoContext {
	get(id: string): ItemInfo | undefined;
	open(id: string): void;
}

export const setItemInfo = (ctx: ItemInfoContext) => setContext(KEY, ctx);
export const getItemInfo = () => getContext<ItemInfoContext | undefined>(KEY);
