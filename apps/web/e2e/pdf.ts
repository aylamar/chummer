// SPDX-License-Identifier: GPL-3.0-or-later

/** A small PDF with one line of text on each page, standing in for a rulebook. */
export function makePdf(pages: readonly string[], labelsFrom?: number): Buffer {
	const labels =
		labelsFrom === undefined ? '' : `/PageLabels << /Nums [0 << /S /D /St ${labelsFrom} >>] >>`;
	const objects = [
		`<< /Type /Catalog /Pages 2 0 R ${labels} >>`,
		`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] >>`,
		'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
		...pages.flatMap((text, i) => {
			const draw = `BT /F1 20 Tf 40 700 Td (${text.replace(/[\\()]/g, '\\$&')}) Tj ET`;
			return [
				`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`,
				`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`
			];
		})
	];
	let out = '%PDF-1.4\n';
	const starts = objects.map((body, i) => {
		const at = out.length;
		out += `${i + 1} 0 obj\n${body}\nendobj\n`;
		return at;
	});
	const xref = out.length;
	out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
	for (const at of starts) out += `${String(at).padStart(10, '0')} 00000 n \n`;
	out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
	return Buffer.from(out, 'latin1');
}
