// SPDX-License-Identifier: GPL-3.0-or-later
/** Chummer's build methods as players know them. */
export const BUILD_METHOD_LABELS: Record<string, string> = {
	Priority: 'Priority',
	SumtoTen: 'Sum to Ten',
	Karma: 'Point buy (karma)',
	LifeModule: 'Life modules'
};

/** What each method asks of the player, for choosing one. */
export const BUILD_METHOD_HINTS: Record<string, string> = {
	Priority:
		'Rank metatype, attributes, magic, skills and money from A to E, each letter once. The usual way, and a good first choice.',
	SumtoTen:
		'Like Priority, but each letter has a point value and you have a total to spend, so letters can repeat.',
	Karma: 'Buy everything from one pool of karma. The most freedom, and the most counting.',
	LifeModule:
		'Pick where your runner grew up, studied and worked. Each step brings its own skills and qualities.'
};

export const buildMethodLabel = (method: string) => BUILD_METHOD_LABELS[method] ?? method;
