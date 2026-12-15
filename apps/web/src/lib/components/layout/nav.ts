// SPDX-License-Identifier: GPL-3.0-or-later
import HomeIcon from '@lucide/svelte/icons/house';
import UsersIcon from '@lucide/svelte/icons/users';
import BookIcon from '@lucide/svelte/icons/book-open';
import type { Component } from 'svelte';

export interface NavItem {
	href: string;
	label: string;
	icon: Component;
}

export const mainNav: NavItem[] = [
	{ href: '/', label: 'Home', icon: HomeIcon },
	{ href: '/characters', label: 'Characters', icon: UsersIcon },
	{ href: '/rules', label: 'Rules', icon: BookIcon }
];

/** True when `pathname` is inside the section that `href` links to. */
export function isActive(pathname: string, href: string): boolean {
	if (href === '/') return pathname === '/';
	return pathname === href || pathname.startsWith(href + '/');
}
