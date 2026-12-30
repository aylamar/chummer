// SPDX-License-Identifier: GPL-3.0-or-later
import type { SpiritCategory } from '@chummer/engine';

/** "Combat and health", or nothing for a spirit that covers no spell category. */
export function categoryNames(categories: readonly SpiritCategory[]): string {
	const text = categories.join(', ').replace(/, (?=[^,]*$)/, ' and ');
	return text.charAt(0).toUpperCase() + text.slice(1);
}
