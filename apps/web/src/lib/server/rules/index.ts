// SPDX-License-Identifier: GPL-3.0-or-later
import { DATA_DIR } from '$app/env/private';
import { PackStorage } from './storage.ts';

export const packStorage = new PackStorage(DATA_DIR);
