// SPDX-License-Identifier: GPL-3.0-or-later
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPanelHistory } from './panel-history.ts';

describe('panel history', () => {
	/** The entries of the tab; true for a marked one. */
	let entries: boolean[];
	let queue: (() => void)[];
	let closed: string[];
	let panels: ReturnType<typeof createPanelHistory>;
	const settle = () => queue.splice(0).forEach((fn) => fn());
	const back = () => {
		entries.pop();
		panels.moved();
	};
	/** A sheet that reports closing the way the component does. */
	function sheet(name: string) {
		const done = panels.opened(() => {
			closed.push(name);
			done();
		});
		return done;
	}
	beforeEach(() => {
		entries = [false];
		queue = [];
		closed = [];
		panels = createPanelHistory({
			push: () => entries.push(true),
			back,
			marked: () => entries.at(-1) === true,
			later: (fn) => queue.push(fn)
		});
	});

	it('closes the sheet on Back and stays on the page', () => {
		sheet('dice');
		expect(entries).toEqual([false, true]);
		back();
		settle();
		expect(closed).toEqual(['dice']);
		expect(entries).toEqual([false]);
	});

	it('removes its entry when the sheet is closed another way', () => {
		const done = sheet('dice');
		done();
		settle();
		expect(entries).toEqual([false]);
		expect(closed).toEqual([]);
	});

	it('shares the entry when one sheet hands over to the next', () => {
		const picker = sheet('picker');
		picker();
		sheet('question');
		settle();
		expect(entries).toEqual([false, true]);
		back();
		expect(closed).toEqual(['question']);
	});

	it('keeps a sheet that opens while the last one is still being left', () => {
		let arrive = () => {};
		panels = createPanelHistory({
			push: () => entries.push(true),
			// Like a browser, which goes back a moment after it is asked to.
			back: () => (arrive = back),
			marked: () => entries.at(-1) === true,
			later: (fn) => queue.push(fn)
		});
		sheet('first')();
		settle();
		sheet('second');
		arrive();
		expect(closed).toEqual([]);
		expect(entries).toEqual([false, true]);
		back();
		expect(closed).toEqual(['second']);
	});

	it('closes one sheet at a time when they are stacked', () => {
		sheet('under');
		sheet('over');
		back();
		settle();
		expect(closed).toEqual(['over']);
		expect(entries).toEqual([false, true]);
		back();
		settle();
		expect(closed).toEqual(['over', 'under']);
		expect(entries).toEqual([false]);
	});

	it('does not go back after a link in the sheet was followed', () => {
		const done = sheet('manage');
		entries.push(false);
		done();
		settle();
		expect(entries).toEqual([false, true, false]);
	});

	it('tells when a closed sheet has left its entry', async () => {
		const reached = vi.fn();
		const later: (() => void)[] = [];
		const own = createPanelHistory({
			push: () => entries.push(true),
			back: () => void entries.pop(),
			marked: () => entries.at(-1)!,
			later: (fn) => later.push(fn)
		});
		const run = async () => {
			later.splice(0).forEach((fn) => fn());
			await Promise.resolve();
		};
		// Nothing to leave.
		void own.settled().then(reached);
		await run();
		expect(reached).toHaveBeenCalledTimes(1);

		const first = own.opened(() => {});
		const second = own.opened(() => {});
		second();
		void own.settled().then(reached);
		await run();
		// The first sheet still needs the entry.
		expect(reached).toHaveBeenCalledTimes(2);

		first();
		void own.settled().then(reached);
		await run();
		expect(reached).toHaveBeenCalledTimes(2);
		// The browser reports it.
		own.moved();
		await run();
		expect(reached).toHaveBeenCalledTimes(3);
	});
});
