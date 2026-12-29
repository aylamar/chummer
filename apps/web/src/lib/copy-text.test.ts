// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { copyText } from './copy-text.ts';

const field = { style: {}, focus: vi.fn(), select: vi.fn(), remove: vi.fn(), value: '' };
const execCommand = vi.fn();
const focus = vi.fn();
const near = { after: vi.fn(), focus } as unknown as HTMLElement;
beforeEach(() => {
	vi.clearAllMocks();
	vi.stubGlobal('document', { createElement: () => field, execCommand });
});
afterEach(() => vi.unstubAllGlobals());

it('uses the clipboard where there is one', async () => {
	const writeText = vi.fn(() => Promise.resolve());
	vi.stubGlobal('navigator', { clipboard: { writeText } });
	expect(await copyText('a link', near)).toBe(true);
	expect(writeText).toHaveBeenCalledWith('a link');
	expect(execCommand).not.toHaveBeenCalled();
});

it.each([
	['over plain http, which has no clipboard', undefined],
	['when the clipboard is refused', { writeText: () => Promise.reject(new Error('no')) }]
])('copies the older way %s', async (_, clipboard) => {
	vi.stubGlobal('navigator', { clipboard });
	execCommand.mockReturnValue(true);
	expect(await copyText('a link', near)).toBe(true);
	expect(field.value).toBe('a link');
	expect(field.remove).toHaveBeenCalled();
	expect(focus).toHaveBeenCalled();
});

it('says so when nothing was copied', async () => {
	vi.stubGlobal('navigator', {});
	execCommand.mockReturnValueOnce(false);
	expect(await copyText('a link', near)).toBe(false);
	execCommand.mockImplementationOnce(() => {
		throw new Error('no');
	});
	expect(await copyText('a link', near)).toBe(false);
	expect(field.remove).toHaveBeenCalledTimes(2);
});
