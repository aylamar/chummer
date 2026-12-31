// SPDX-License-Identifier: GPL-3.0-or-later
// Reads PDFs from the device. Nothing here sends a file anywhere.
//
// Chrome, Edge and other Chromium browsers can remember a folder or file and read it again later
// (the File System Access API). Safari and Firefox only hand over files once, so the browser has to
// keep its own copy of each book.

/** What TypeScript's DOM types leave out, because only Chromium has it. */
interface Permissions {
	queryPermission(o: { mode: 'read' }): Promise<PermissionState>;
	requestPermission(o: { mode: 'read' }): Promise<PermissionState>;
}
interface Pickers {
	showDirectoryPicker?(o: { id: string; mode: 'read' }): Promise<FileSystemDirectoryHandle>;
	showOpenFilePicker?(o: {
		id: string;
		multiple: true;
		types: { description: string; accept: Record<string, string[]> }[];
	}): Promise<FileSystemFileHandle[]>;
}

/** Where a book's PDF is. */
export type Source =
	| { folder: FileSystemDirectoryHandle; path: string[] }
	| { handle: FileSystemFileHandle }
	| { copy: Blob };

export interface FoundFile {
	name: string;
	file: File;
	source: Source;
}

/** Why a book cannot be read, in words for the reader. */
export class BookError extends Error {}

const isPdf = (name: string) => /\.pdf$/i.test(name) && !name.startsWith('.');
const pickers = () => globalThis as unknown as Pickers;

/** Whether this browser can remember files, rather than copy them. */
export const remembersFiles = () => typeof pickers().showDirectoryPicker === 'function';

/** Null when the reader closes the picker. */
async function unlessCancelled<T>(pick: Promise<T>): Promise<T | null> {
	try {
		return await pick;
	} catch (e) {
		if ((e as Error).name === 'AbortError') return null;
		throw e;
	}
}

/** Ask for a folder and find the PDFs in it and in the folders inside it. */
export async function pickFolder(): Promise<FoundFile[] | null> {
	const folder = await unlessCancelled(
		pickers().showDirectoryPicker!({ id: 'rulebooks', mode: 'read' })
	);
	return folder && pdfsIn(folder);
}

export async function pdfsIn(folder: FileSystemDirectoryHandle): Promise<FoundFile[]> {
	const out: FoundFile[] = [];
	const walk = async (dir: FileSystemDirectoryHandle, path: string[]) => {
		for await (const [name, entry] of dir.entries()) {
			if (entry.kind === 'directory') await walk(entry, [...path, name]);
			else if (isPdf(name))
				out.push({
					name,
					file: await entry.getFile(),
					source: { folder, path: [...path, name] }
				});
		}
	};
	await walk(folder, []);
	return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Ask for PDFs one by one. */
export async function pickFiles(): Promise<FoundFile[] | null> {
	const handles = await unlessCancelled(
		pickers().showOpenFilePicker!({
			id: 'rulebooks',
			multiple: true,
			types: [{ description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }]
		})
	);
	return (
		handles &&
		Promise.all(
			handles.map(async (handle) => ({
				name: handle.name,
				file: await handle.getFile(),
				source: { handle }
			}))
		)
	);
}

/** The PDFs among files from a form field, which the browser would have to copy. */
export const uploadedPdfs = (files: Iterable<File>): FoundFile[] =>
	[...files]
		.filter((f) => isPdf(f.name))
		.map((file) => ({ name: file.name, file, source: { copy: file } }))
		.sort((a, b) => a.name.localeCompare(b.name));

/** The PDF of a linked book. Call it from a tap: the browser may have to ask for access again. */
export async function readSource(source: Source): Promise<Blob> {
	if ('copy' in source) return source.copy;
	const root = 'folder' in source ? source.folder : source.handle;
	const ask = root as unknown as Permissions;
	const mode = { mode: 'read' } as const;
	if (
		(await ask.queryPermission(mode)) !== 'granted' &&
		(await ask.requestPermission(mode)) !== 'granted'
	)
		throw new BookError(
			`Your browser needs your permission to read ${'folder' in source ? 'the folder with your rulebooks' : 'this file'}.`
		);
	try {
		if ('handle' in source) return await source.handle.getFile();
		let dir = source.folder;
		for (const name of source.path.slice(0, -1)) dir = await dir.getDirectoryHandle(name);
		return await (await dir.getFileHandle(source.path.at(-1)!)).getFile();
	} catch (e) {
		if ((e as Error).name === 'NotFoundError')
			throw new BookError('The PDF is no longer where it was. Choose it again.');
		throw e;
	}
}
