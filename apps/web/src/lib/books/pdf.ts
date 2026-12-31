// SPDX-License-Identifier: GPL-3.0-or-later
// Reads and draws PDFs with PDF.js, which is only downloaded once a PDF is opened. The browsers' own
// viewers would do, but on iPhones they cannot open at a page and on Android they are often missing.
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { bookByName, booksInText, offsetByLabels, type Hit, type KnownBook } from './match.ts';

/** Decoders and fonts that PDF.js asks for by name when a PDF needs them. */
const assets = import.meta.glob<string>(
	[
		'/node_modules/pdfjs-dist/wasm/*.wasm',
		'!/node_modules/pdfjs-dist/wasm/quickjs-eval.wasm',
		'/node_modules/pdfjs-dist/standard_fonts/*.{ttf,pfb}'
	],
	{ query: '?url&no-inline', import: 'default', eager: true }
);

class Assets {
	async fetch({ filename }: { filename: string }): Promise<Uint8Array> {
		const url = Object.entries(assets).find(([path]) => path.endsWith(`/${filename}`))?.[1];
		const res = url && (await fetch(url));
		if (!res || !res.ok) throw new Error(`Could not load ${filename}`);
		return new Uint8Array(await res.arrayBuffer());
	}
}

/** The build for older browsers too: the other one needs this year's. */
async function load() {
	const [pdfjs, worker] = await Promise.all([
		import('pdfjs-dist/legacy/build/pdf.mjs'),
		import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')
	]);
	pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
	return pdfjs;
}

export interface OpenPdf {
	doc: PDFDocumentProxy;
	close(): void;
}

/** Open a PDF, reading only the parts that are needed: rulebooks can be hundreds of megabytes. */
export async function openPdf(file: Blob): Promise<OpenPdf> {
	const pdfjs = await load();
	class FileRange extends pdfjs.PDFDataRangeTransport {
		override requestDataRange(begin: number, end: number) {
			file
				.slice(begin, end)
				.arrayBuffer()
				.then(
					(b) => this.onDataRange(begin, new Uint8Array(b)),
					// The file was moved or changed while it was open.
					() => void task.destroy()
				);
		}
	}
	const task = pdfjs.getDocument({
		range: new FileRange(file.size, null),
		rangeChunkSize: 2 ** 18,
		disableAutoFetch: true,
		disableStream: true,
		disableWorkerRendering: true,
		BinaryDataFactory: Assets,
		// Assets finds the files, but PDF.js wants an address to be set.
		wasmUrl: '/',
		standardFontDataUrl: '/',
		verbosity: 0
	});
	return { doc: await task.promise, close: () => void task.destroy() };
}

/** Chummer looks for a book's sentence on this many pages. */
const FRONT_PAGES = 15;

/** Which books a PDF may be. None for a file that cannot be read. */
export async function scanPdf(
	fileName: string,
	file: Blob,
	books: readonly KnownBook[]
): Promise<Hit[]> {
	// Outside the try: when PDF.js itself cannot be loaded, no file can be read.
	await load();
	let pdf: OpenPdf | undefined;
	try {
		pdf = await openPdf(file);
		const pages: string[] = [];
		for (let n = 1; n <= Math.min(FRONT_PAGES, pdf.doc.numPages); n++) {
			const { items } = await (await pdf.doc.getPage(n)).getTextContent();
			pages.push(items.map((i) => ('str' in i ? i.str : '')).join(''));
		}
		const hits = booksInText(pages, books);
		if (hits.length) return hits;
		const code = bookByName(fileName, books);
		return code ? [{ code, offset: offsetByLabels(await pdf.doc.getPageLabels()), rank: 2 }] : [];
	} catch {
		return [];
	} finally {
		pdf?.close();
	}
}

/** Phones refuse canvases much larger than this. */
const MAX_PIXELS = 16_000_000;

/** Draw a page into an element, `width` CSS pixels wide, with its text on top for selecting. */
export async function drawPage(
	into: HTMLElement,
	doc: PDFDocumentProxy,
	pageNumber: number,
	width: number,
	signal: AbortSignal
): Promise<void> {
	const pdfjs = await load();
	const page = await doc.getPage(pageNumber);
	if (signal.aborted) return;
	const scale = width / page.getViewport({ scale: 1 }).width;
	const viewport = page.getViewport({ scale });
	const sharp = Math.min(
		window.devicePixelRatio || 1,
		Math.sqrt(MAX_PIXELS / (viewport.width * viewport.height))
	);
	const canvas = document.createElement('canvas');
	canvas.width = Math.floor(viewport.width * sharp);
	canvas.height = Math.floor(viewport.height * sharp);
	canvas.style.width = `${viewport.width}px`;
	canvas.style.height = `${viewport.height}px`;
	const drawing = page.render({
		canvas,
		viewport,
		transform: sharp === 1 ? undefined : [sharp, 0, 0, sharp, 0, 0]
	});
	const stop = () => drawing.cancel();
	signal.addEventListener('abort', stop);
	try {
		await drawing.promise;
	} catch (e) {
		if (signal.aborted) return;
		throw e;
	} finally {
		signal.removeEventListener('abort', stop);
	}
	const text = document.createElement('div');
	text.className = 'pdf-text';
	text.style.setProperty('--total-scale-factor', String(scale));
	const layer = new pdfjs.TextLayer({
		textContentSource: await page.getTextContent(),
		container: text,
		viewport
	});
	await layer.render();
	if (!signal.aborted) into.replaceChildren(canvas, text);
}
