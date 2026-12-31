// SPDX-License-Identifier: GPL-3.0-or-later
import HomeIcon from '@lucide/svelte/icons/house';
import UsersIcon from '@lucide/svelte/icons/users';
import CampaignIcon from '@lucide/svelte/icons/swords';
import NotesIcon from '@lucide/svelte/icons/notebook-pen';
import BookIcon from '@lucide/svelte/icons/book-open';
import ShieldIcon from '@lucide/svelte/icons/shield';
import type { Component } from 'svelte';

export interface NavItem {
	href: string;
	label: string;
	/** The pages it stands for, when they are more than those below `href`. */
	section?: string;
	/** Pages elsewhere that belong to it. */
	also?: string[];
	icon: Component;
}

export const mainNav: NavItem[] = [
	{ href: '/', label: 'Home', icon: HomeIcon },
	{ href: '/characters', label: 'Characters', icon: UsersIcon },
	{ href: '/campaigns', label: 'Campaigns', icon: CampaignIcon },
	{ href: '/notes', label: 'Notes', icon: NotesIcon },
	{ href: '/rules', label: 'Rules', also: ['/books'], icon: BookIcon }
];

export const adminNav: NavItem = {
	href: '/admin/users',
	section: '/admin',
	label: 'Admin',
	icon: ShieldIcon
};

/** Navigation for the current user: admins get an extra Admin tab. */
export function navFor(user: { role: string } | null): NavItem[] {
	return user?.role === 'admin' ? [...mainNav, adminNav] : mainNav;
}

/** True when `pathname` is inside the section that the item links to. */
export function isActive(
	pathname: string,
	{ href: link, section, also }: Pick<NavItem, 'href' | 'section' | 'also'>
): boolean {
	if (also?.includes(pathname)) return true;
	const href = section ?? link;
	if (href === '/') return pathname === '/';
	return pathname === href || pathname.startsWith(href + '/');
}
