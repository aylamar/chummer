// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeLzma, LzmaError } from './lzma.ts';

// test-data holds a synthetic XML file (not Chummer data) compressed with Python's lzma module in
// the .lzma layout Chummer uses: once with an end marker and unknown size, once with the size set.
const dir = resolve(import.meta.dirname, '../test-data');
const read = (f: string) => new Uint8Array(readFileSync(resolve(dir, f)));

describe('decodeLzma', () => {
	const want = read('sample.xml');

	it('decodes a stream with an end marker', () => {
		expect(decodeLzma(read('sample-endmarker.chum5lz'))).toEqual(want);
	});

	it('decodes a stream with a known size', () => {
		expect(decodeLzma(read('sample-sized.chum5lz'))).toEqual(want);
	});

	it('rejects input that is not LZMA', () => {
		expect(() => decodeLzma(new Uint8Array([1, 2, 3]))).toThrow(LzmaError);
		const badProps = read('sample-sized.chum5lz').slice();
		badProps[0] = 250;
		expect(() => decodeLzma(badProps)).toThrow('Bad LZMA properties');
		const badStart = read('sample-sized.chum5lz').slice();
		badStart[13] = 1;
		expect(() => decodeLzma(badStart)).toThrow(LzmaError);
	});

	it('rejects truncated and oversized input', () => {
		const data = read('sample-sized.chum5lz');
		expect(() => decodeLzma(data.subarray(0, 200))).toThrow(LzmaError);
		const huge = data.slice();
		huge[12] = 1;
		expect(() => decodeLzma(huge)).toThrow('too large');
	});

	it('stops at the output limit, whether or not the size is stated', () => {
		const sized = read('sample-sized.chum5lz');
		const unsized = read('sample-endmarker.chum5lz');
		for (const data of [sized, unsized]) {
			expect(decodeLzma(data, want.length)).toEqual(want);
			expect(() => decodeLzma(data, want.length - 1)).toThrow('too large');
		}
	});

	it('rejects a corrupt body', () => {
		const data = read('sample-endmarker.chum5lz').slice();
		for (let i = 40; i < data.length; i += 7) data[i] = data[i]! ^ 0x5a;
		expect(() => decodeLzma(data)).toThrow(LzmaError);
	});
});
