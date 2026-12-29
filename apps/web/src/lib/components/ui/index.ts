// SPDX-License-Identifier: GPL-3.0-or-later
// shadcn-svelte style components, copied into the repo and built on Bits UI primitives.
export { default as Button, buttonVariants } from './button.svelte';
export { default as Input } from './input.svelte';
export { default as Select } from './select.svelte';
export { default as Textarea } from './textarea.svelte';
export { default as Label } from './label.svelte';
export { default as Card } from './card.svelte';
export { confirmFirst, type Question } from './confirm.svelte.ts';
export { blocked, forget, type Reason } from './blocked.svelte.ts';
export { default as CopyButton } from './copy-button.svelte';
export { default as Sheet } from './sheet.svelte';
export { default as Field } from './field.svelte';
export { default as Alert } from './alert.svelte';
export { default as TabList } from './tab-list.svelte';
export { default as DisclosureRow } from './disclosure-row.svelte';
export { default as FilterBar } from './filter-bar.svelte';

/** What `onchange` of an Input, Select or Textarea gets. ESLint cannot tell in a component's props. */
export type FieldEvent<T extends HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement> =
	Event & { currentTarget: T };
