// SPDX-License-Identifier: GPL-3.0-or-later
import MarkdownIt from 'markdown-it';

// HTML in a note is shown as it was typed, and links to javascript: and the like stay text, so what
// this returns is safe to put on the page. Pictures would load from other sites, which would then
// learn who reads the note: they become links.
const md = new MarkdownIt({ html: false, linkify: true, breaks: true });
md.renderer.rules.link_open = (tokens, i, options, _env, self) => {
	tokens[i].attrSet('target', '_blank');
	tokens[i].attrSet('rel', 'noopener noreferrer nofollow');
	return self.renderToken(tokens, i, options);
};
md.renderer.rules.image = (tokens, i) => {
	const { escapeHtml } = md.utils;
	const src = String(tokens[i].attrGet('src') ?? '');
	return `<a href="${escapeHtml(src)}" target="_blank" rel="noopener noreferrer nofollow">${escapeHtml(tokens[i].content || src)}</a>`;
};
// The page has headings of its own above the note's.
for (const rule of ['heading_open', 'heading_close'])
	md.renderer.rules[rule] = (tokens, i, options, _env, self) => {
		const level = Number(tokens[i].tag.slice(1));
		tokens[i].tag = `h${Math.min(level + 1, 6)}`;
		return self.renderToken(tokens, i, options);
	};

export const renderMarkdown = (text: string): string => md.render(text);
