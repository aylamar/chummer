// SPDX-License-Identifier: GPL-3.0-or-later
/** Chummer's build methods as players know them. */
export const BUILD_METHOD_LABELS: Record<string, string> = {
	Priority: 'Priority',
	SumtoTen: 'Sum to Ten',
	Karma: 'Point buy (karma)',
	LifeModule: 'Life modules'
};

export const buildMethodLabel = (method: string) => BUILD_METHOD_LABELS[method] ?? method;
