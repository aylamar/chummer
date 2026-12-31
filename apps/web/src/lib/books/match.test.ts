// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it } from 'vitest';
import { assign, bookByName, booksInText, offsetByLabels, type KnownBook } from './match.ts';

const book = (code: string, name: string, ...matches: KnownBook['matches']) => ({
	code,
	name,
	matches
});
const SR5 = book(
	'SR5',
	'Shadowrun 5th Edition',
	{ language: 'de-de', text: 'Der erste Satz des Buches', page: 8 },
	{ language: 'en-us', text: "It's the first “official” sentence", page: 8 }
);
const RF = book('RF', 'Run Faster', { language: 'en-us', text: 'Run, omae, run', page: 6 });
const books = [
	SR5,
	RF,
	book('SG', 'Street Grimoire'),
	book('SGE', 'Street Grimoire Errata'),
	book('CA', 'Cutting Aces'),
	book('SHB', 'Schattenhandbuch (German-Only)')
];

it('finds a book by its sentence, however the PDF breaks it up, and counts its pages from there', () => {
	const pages = ['Cover', '', '8 It\'s the ﬁrst\n"offi- cial" sen tence of it'];
	expect(booksInText(pages, books)).toEqual([{ code: 'SR5', offset: -5, rank: 0 }]);
	expect(booksInText(['', 'der erste SATZ des Buches'], books)).toEqual([
		{ code: 'SR5', offset: -6, rank: 1 }
	]);
	expect(booksInText(['Something else'], books)).toEqual([]);
	// A sentence that is missing from the data matches nothing rather than everything.
	expect(booksInText([''], [book('X', 'X', { language: 'en-us', text: '', page: 1 })])).toEqual([]);
});

it.each([
	['SR5.pdf', 'SR5'],
	['sr5.PDF', 'SR5'],
	['SR5 Core Rulebook.pdf', 'SR5'],
	['Shadowrun 5th Edition - Core Rulebook.pdf', 'SR5'],
	['CAT27000 Shadowrun 5th Edition.pdf', 'SR5'],
	['Shadowrun 5th Edition - Run Faster.pdf', 'RF'],
	['Run_Faster_(Shadowrun_5th_Edition).pdf', 'RF'],
	['SR5 - RF.pdf', 'RF'],
	['Street Grimoire.pdf', 'SG'],
	['Street-Grimoire-Errata v2.pdf', 'SGE'],
	['Schattenhandbuch.pdf', 'SHB'],
	// Not taken for the core book, nor for a book whose code is part of a word.
	['Shadowrun 5th Edition - Some Adventure.pdf', undefined],
	['Cars.pdf', undefined]
])('takes %s for %s', (name, code) => expect(bookByName(name, books)).toBe(code));

it('counts pages by the labels of the PDF', () => {
	expect(offsetByLabels(['i', 'ii', '1', '2', '3'])).toBe(2);
	expect(offsetByLabels(['Cover', 'A', 'B'])).toBe(0);
	expect(offsetByLabels(null)).toBe(0);
});

it('gives each book its surest file, and a file more than one book', () => {
	const got = assign([
		{ file: 'named', hits: [{ code: 'SR5', offset: 0, rank: 2 }] },
		{
			file: 'read',
			hits: [
				{ code: 'SR5', offset: 1, rank: 0 },
				{ code: 'RF', offset: 9, rank: 0 }
			]
		},
		{ file: 'second copy', hits: [{ code: 'SR5', offset: 3, rank: 0 }] }
	]);
	expect(got.get('SR5')).toMatchObject({ file: 'read', offset: 1 });
	expect(got.get('RF')).toMatchObject({ file: 'read', offset: 9 });
});
