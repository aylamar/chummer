// SPDX-License-Identifier: GPL-3.0-or-later

/** Attachment for a row that scrolls sideways: fades the edges that have more behind them. */
export function edgeFade(node: HTMLElement) {
	const update = () => {
		const left = node.scrollLeft > 4;
		const right = node.scrollLeft + node.clientWidth < node.scrollWidth - 4;
		node.style.maskImage =
			left || right
				? `linear-gradient(to right, ${left ? 'transparent, black 2.5rem' : 'black'}, ${
						right ? 'black calc(100% - 2.5rem), transparent' : 'black'
					})`
				: '';
	};
	const resized = new ResizeObserver(update);
	resized.observe(node);
	node.addEventListener('scroll', update, { passive: true });
	update();
	return () => {
		resized.disconnect();
		node.removeEventListener('scroll', update);
	};
}
