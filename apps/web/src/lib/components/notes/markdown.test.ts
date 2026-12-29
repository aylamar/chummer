// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it } from 'vitest';
import { renderMarkdown } from './markdown.ts';

it('shows headings, bold, lists and links', () => {
	const html = renderMarkdown('# Run\n\n**Pay** and *tip*\nnext\n\n- one\n\nhttps://example.com');
	expect(html).toContain('<h2>Run</h2>');
	expect(html).toContain('<strong>Pay</strong> and <em>tip</em><br>');
	expect(html).toContain('<li>one</li>');
	expect(html).toContain(
		'<a href="https://example.com" target="_blank" rel="noopener noreferrer nofollow">'
	);
	expect(renderMarkdown('###### six')).toContain('<h6>');
});

it('runs nothing that a note brings along', () => {
	expect(renderMarkdown('<img src=x onerror=alert(1)><script>x</script>')).not.toMatch(
		/<(img|script)/
	);
	expect(renderMarkdown('[x](javascript:alert(1)) [y](data:text/html,x)')).not.toContain('href');
});

it('links to pictures instead of loading them', () => {
	const html = renderMarkdown('![a "map"](https://example.com/x.png?a=1&b=2)');
	expect(html).not.toContain('<img');
	expect(html).toContain('href="https://example.com/x.png?a=1&amp;b=2"');
	expect(html).toContain('>a &quot;map&quot;</a>');
	expect(renderMarkdown('![x](javascript:alert(1))')).not.toContain('href');
	expect(renderMarkdown('![](https://example.com/x.png)')).toContain('>https://example.com/x.png<');
});
