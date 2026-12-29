// SPDX-License-Identifier: GPL-3.0-or-later
import type { ItemPrompt } from '@chummer/engine';

/** What a prompt-field starts with: a list has its first option picked. */
export const firstAnswer = (prompt: ItemPrompt | undefined): string =>
	prompt?.kind === 'choice' ? (prompt.options[0] ?? '') : '';
