// SPDX-License-Identifier: GPL-3.0-or-later
import { page } from '$app/state';
import type { Choices } from '#lib/settings.ts';

/** Whether the reader's account says that they roll real dice. */
export const usesOwnDice = () =>
	(page.data as { user?: { settings: Choices } | null }).user?.settings.dice === 'own';
