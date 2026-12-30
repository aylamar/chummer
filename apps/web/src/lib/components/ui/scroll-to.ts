// SPDX-License-Identifier: GPL-3.0-or-later

/** Scrolls a sideways row so that `item` is in view, clear of the faded edges. Moves only the row. */
export function scrollRowTo(row: HTMLElement, item: Element | null | undefined) {
	if (!item) return;
	const bar = row.getBoundingClientRect();
	const box = item.getBoundingClientRect();
	const spare = 40;
	if (box.left < bar.left + spare) row.scrollLeft -= bar.left + spare - box.left;
	else if (box.right > bar.right - spare) row.scrollLeft += box.right - bar.right + spare;
}
