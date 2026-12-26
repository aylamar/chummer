// SPDX-License-Identifier: GPL-3.0-or-later
// LZMA decoder for .chum5lz files: the ".lzma" (LZMA-alone) layout that Chummer writes with the
// 7-Zip SDK (Chummer/Backend/Helpers/LzmaHelper.cs: DecompressLzmaFile): 5 property bytes, the
// uncompressed size as a little-endian 64-bit integer, then the LZMA stream.
// Written from the LZMA specification (Igor Pavlov's public domain LzmaSpec.cpp).

const kNumBitModelTotalBits = 11;
const kBitModelTotal = 1 << kNumBitModelTotalBits;
const kNumMoveBits = 5;
const kTopValue = 1 << 24;
const PROB_INIT = kBitModelTotal >>> 1;

export class LzmaError extends Error {}

class RangeDecoder {
	range = 0xffffffff;
	code = 0;
	pos: number;
	constructor(
		private readonly input: Uint8Array,
		start: number
	) {
		this.pos = start;
		if (this.byte() !== 0) throw new LzmaError('Corrupt LZMA stream');
		for (let i = 0; i < 4; i++) this.code = ((this.code << 8) | this.byte()) >>> 0;
		if (this.code === this.range) throw new LzmaError('Corrupt LZMA stream');
	}
	private byte(): number {
		if (this.pos >= this.input.length) throw new LzmaError('Unexpected end of LZMA data');
		return this.input[this.pos++]!;
	}
	private normalize() {
		if (this.range < kTopValue) {
			this.range = (this.range << 8) >>> 0;
			this.code = ((this.code << 8) | this.byte()) >>> 0;
		}
	}
	directBits(numBits: number): number {
		let res = 0;
		do {
			this.range >>>= 1;
			this.code = (this.code - this.range) >>> 0;
			const t = 0 - (this.code >>> 31);
			this.code = (this.code + (this.range & t)) >>> 0;
			if (this.code === this.range) throw new LzmaError('Corrupt LZMA stream');
			this.normalize();
			res = ((res << 1) + t + 1) >>> 0;
		} while (--numBits);
		return res;
	}
	bit(probs: Uint16Array, i: number): number {
		const v = probs[i]!;
		const bound = (this.range >>> kNumBitModelTotalBits) * v;
		let symbol: number;
		if (this.code < bound) {
			probs[i] = v + ((kBitModelTotal - v) >>> kNumMoveBits);
			this.range = bound >>> 0;
			symbol = 0;
		} else {
			probs[i] = v - (v >>> kNumMoveBits);
			this.code = (this.code - bound) >>> 0;
			this.range = (this.range - bound) >>> 0;
			symbol = 1;
		}
		this.normalize();
		return symbol;
	}
	get finishedOk() {
		return this.code === 0;
	}
}

const probs = (n: number) => new Uint16Array(n).fill(PROB_INIT);

function bitTree(rc: RangeDecoder, p: Uint16Array, numBits: number, offset = 0): number {
	let m = 1;
	for (let i = 0; i < numBits; i++) m = (m << 1) + rc.bit(p, offset + m);
	return m - (1 << numBits);
}

function bitTreeReverse(rc: RangeDecoder, p: Uint16Array, numBits: number, offset = 0): number {
	let m = 1;
	let symbol = 0;
	for (let i = 0; i < numBits; i++) {
		const bit = rc.bit(p, offset + m);
		m = (m << 1) + bit;
		symbol |= bit << i;
	}
	return symbol;
}

const kNumPosBitsMax = 4;
const kNumStates = 12;
const kNumLenToPosStates = 4;
const kNumAlignBits = 4;
const kEndPosModelIndex = 14;
const kNumFullDistances = 1 << (kEndPosModelIndex >>> 1);
const kMatchMinLen = 2;

class LenDecoder {
	choice = probs(2);
	low = probs(kNumPosBitsMax << 3);
	mid = probs(kNumPosBitsMax << 3);
	high = probs(256);
	decode(rc: RangeDecoder, posState: number): number {
		if (rc.bit(this.choice, 0) === 0) return bitTree(rc, this.low, 3, posState << 3);
		if (rc.bit(this.choice, 1) === 0) return 8 + bitTree(rc, this.mid, 3, posState << 3);
		return 16 + bitTree(rc, this.high, 8);
	}
}

/** Largest output accepted. The biggest sample character is about 3 MB of XML. */
export const MAX_LZMA_OUTPUT = 32 * 1024 * 1024;

/**
 * Decode an LZMA-alone stream (.lzma, .chum5lz). A few KB can unpack to gigabytes, so output over
 * `maxOutput` bytes is refused.
 */
export function decodeLzma(input: Uint8Array, maxOutput = MAX_LZMA_OUTPUT): Uint8Array {
	if (input.length < 13) throw new LzmaError('Input is too short for LZMA');
	let d = input[0]!;
	if (d >= 9 * 5 * 5) throw new LzmaError('Bad LZMA properties');
	const lc = d % 9;
	d = Math.floor(d / 9);
	const lp = d % 5;
	const pb = Math.floor(d / 5);
	let dictSize = 0;
	for (let i = 0; i < 4; i++) dictSize |= input[1 + i]! << (8 * i);
	dictSize >>>= 0;
	if (dictSize < 1 << 12) dictSize = 1 << 12;

	let unpackSize = 0;
	let sizeKnown = false;
	for (let i = 0; i < 8; i++) {
		const b = input[5 + i]!;
		if (b !== 0xff) sizeKnown = true;
		unpackSize += b * 2 ** (8 * i);
	}
	if (sizeKnown && unpackSize > maxOutput) throw new LzmaError('LZMA output is too large');

	const rc = new RangeDecoder(input, 13);
	let out = new Uint8Array(
		sizeKnown ? unpackSize : Math.min(Math.max(input.length * 4, 1 << 16), maxOutput)
	);
	let outPos = 0;
	const grow = (need: number) => {
		if (need > maxOutput) throw new LzmaError('LZMA output is too large');
		if (need <= out.length) return;
		const next = new Uint8Array(Math.min(Math.max(need, out.length * 2), maxOutput));
		next.set(out);
		out = next;
	};
	const getByte = (dist: number) => out[outPos - dist]!;

	const literalProbs = probs(0x300 << (lc + lp));
	const posSlot = probs(kNumLenToPosStates << 6);
	const posDecoders = probs(1 + kNumFullDistances - kEndPosModelIndex);
	const align = probs(1 << kNumAlignBits);
	const isMatch = probs(kNumStates << kNumPosBitsMax);
	const isRep = probs(kNumStates);
	const isRepG0 = probs(kNumStates);
	const isRepG1 = probs(kNumStates);
	const isRepG2 = probs(kNumStates);
	const isRep0Long = probs(kNumStates << kNumPosBitsMax);
	const lenDecoder = new LenDecoder();
	const repLenDecoder = new LenDecoder();

	const decodeDistance = (len: number): number => {
		const lenState = Math.min(len, kNumLenToPosStates - 1);
		const slot = bitTree(rc, posSlot, 6, lenState << 6);
		if (slot < 4) return slot;
		const numDirectBits = (slot >>> 1) - 1;
		let dist = ((2 | (slot & 1)) << numDirectBits) >>> 0;
		if (slot < kEndPosModelIndex)
			dist += bitTreeReverse(rc, posDecoders, numDirectBits, dist - slot);
		else {
			dist += (rc.directBits(numDirectBits - kNumAlignBits) << kNumAlignBits) >>> 0;
			dist += bitTreeReverse(rc, align, kNumAlignBits);
		}
		return dist >>> 0;
	};

	let state = 0;
	let rep0 = 0;
	let rep1 = 0;
	let rep2 = 0;
	let rep3 = 0;
	const pbMask = (1 << pb) - 1;
	const lpMask = (1 << lp) - 1;

	for (;;) {
		if (sizeKnown && outPos === unpackSize) break;
		const posState = outPos & pbMask;
		if (rc.bit(isMatch, (state << kNumPosBitsMax) + posState) === 0) {
			// Literal.
			const prevByte = outPos > 0 ? getByte(1) : 0;
			const litState = ((outPos & lpMask) << lc) + (prevByte >>> (8 - lc));
			const base = 0x300 * litState;
			let symbol = 1;
			if (state >= 7) {
				let matchByte = getByte(rep0 + 1);
				do {
					const matchBit = (matchByte >>> 7) & 1;
					matchByte <<= 1;
					const bit = rc.bit(literalProbs, base + ((1 + matchBit) << 8) + symbol);
					symbol = (symbol << 1) | bit;
					if (matchBit !== bit) break;
				} while (symbol < 0x100);
			}
			while (symbol < 0x100) symbol = (symbol << 1) | rc.bit(literalProbs, base + symbol);
			grow(outPos + 1);
			out[outPos++] = symbol - 0x100;
			state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6;
			continue;
		}
		let len: number;
		if (rc.bit(isRep, state) !== 0) {
			if (outPos === 0) throw new LzmaError('Corrupt LZMA stream');
			if (rc.bit(isRepG0, state) === 0) {
				if (rc.bit(isRep0Long, (state << kNumPosBitsMax) + posState) === 0) {
					// Short rep: one byte from rep0.
					state = state < 7 ? 9 : 11;
					grow(outPos + 1);
					out[outPos] = getByte(rep0 + 1);
					outPos++;
					continue;
				}
			} else {
				let dist: number;
				if (rc.bit(isRepG1, state) === 0) dist = rep1;
				else {
					if (rc.bit(isRepG2, state) === 0) dist = rep2;
					else {
						dist = rep3;
						rep3 = rep2;
					}
					rep2 = rep1;
				}
				rep1 = rep0;
				rep0 = dist;
			}
			len = repLenDecoder.decode(rc, posState);
			state = state < 7 ? 8 : 11;
		} else {
			rep3 = rep2;
			rep2 = rep1;
			rep1 = rep0;
			len = lenDecoder.decode(rc, posState);
			state = state < 7 ? 7 : 10;
			rep0 = decodeDistance(len);
			if (rep0 === 0xffffffff) {
				// End marker.
				if (!rc.finishedOk) throw new LzmaError('Corrupt LZMA stream');
				break;
			}
			if (rep0 >= dictSize || rep0 >= outPos) throw new LzmaError('Corrupt LZMA stream');
		}
		len += kMatchMinLen;
		if (sizeKnown && outPos + len > unpackSize)
			throw new LzmaError('LZMA data is longer than its size');
		grow(outPos + len);
		for (let i = 0; i < len; i++) {
			out[outPos] = out[outPos - rep0 - 1]!;
			outPos++;
		}
	}
	return out.subarray(0, outPos);
}
