// SPDX-License-Identifier: GPL-3.0-or-later
import { STORAGE_QUOTA_MB } from '$app/env/private';

/** How many bytes of characters and portraits one user may store; 0 for no limit. */
export const storageQuota = () => STORAGE_QUOTA_MB * 1024 * 1024;
