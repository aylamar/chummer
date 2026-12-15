// SPDX-License-Identifier: GPL-3.0-or-later
// Raw data pack files on disk, under DATA_DIR/packs/<pack id>/.
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';

export class PackStorage {
	readonly root: string;
	constructor(dataDir: string) {
		this.root = resolve(dataDir, 'packs');
	}

	private dirFor(packId: string): string {
		if (!/^[A-Za-z0-9_-]+$/.test(packId)) throw new Error('Invalid pack id');
		return join(this.root, packId);
	}

	/** Write files (relative path -> text) for a pack. Paths may not escape the pack folder. */
	async write(packId: string, files: Record<string, string>): Promise<string> {
		const dir = this.dirFor(packId);
		for (const [rel, text] of Object.entries(files)) {
			const target = resolve(dir, rel);
			if (!target.startsWith(dir + sep)) throw new Error(`Unsafe path in pack: ${rel}`);
			await mkdir(dirname(target), { recursive: true });
			await writeFile(target, text, 'utf8');
		}
		return relative(this.root, dir);
	}

	/** Read every file of a pack back as relative path -> text. */
	async read(packId: string): Promise<Record<string, string>> {
		const dir = this.dirFor(packId);
		const out: Record<string, string> = {};
		const walk = async (d: string) => {
			for (const entry of await readdir(d, { withFileTypes: true })) {
				const p = join(d, entry.name);
				if (entry.isDirectory()) await walk(p);
				else out[relative(dir, p).split(sep).join('/')] = await readFile(p, 'utf8');
			}
		};
		await walk(dir);
		return out;
	}

	async remove(packId: string): Promise<void> {
		await rm(this.dirFor(packId), { recursive: true, force: true });
	}
}
