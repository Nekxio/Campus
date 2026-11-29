type EmbeddedCode = { tag: string; body: string };

const scriptType = /^(?:module|(?:application|text)\/(?:x-)?(?:java|ecma)script)$/i;

const isInlineCode = (attributes: string, kind: 'script' | 'style') => {
	const values = new Map<string, string>();
	for (const [, name, doubleQuoted, singleQuoted, unquoted] of attributes.matchAll(
		/([^\s"'=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g
	)) {
		const key = name.toLowerCase();
		if (!values.has(key)) values.set(key, doubleQuoted ?? singleQuoted ?? unquoted ?? '');
	}
	const type = values.get('type')?.trim() ?? '';
	return kind === 'style'
		? !type || type.toLowerCase() === 'text/css'
		: !values.has('src') && (!type || scriptType.test(type));
};

const joinEmbeddedCode = (sections: EmbeddedCode[], kind: 'script' | 'style') =>
	sections
		.map(({ tag, body }, index) => {
			const content = body.replace(/^[ \t]*\r?\n|\r?\n[ \t]*$/g, '');
			if (sections.length === 1) return content;
			const opening = tag.replace(/\s+/g, ' ').replaceAll('*/', '* /');
			const label = `${opening} (${index + 1})`;
			return `${kind === 'script' ? `// ${label}` : `/* ${label} */`}\n${content}`;
		})
		.join('\n\n');

export const splitHtmlCode = (source: string) => {
	const markup = /<!--[\s\S]*?(?:-->|$)|<(\/?[a-zA-Z][\w:.-]*)((?:[^"'<>]|"[^"]*"|'[^']*')*)>/g;
	const css: EmbeddedCode[] = [];
	const javascript: EmbeddedCode[] = [];
	const html: string[] = [];
	let position = 0;
	for (let match = markup.exec(source); match; match = markup.exec(source)) {
		const [tag, name, attributes] = match;
		const kind = name?.toLowerCase();
		if (
			!kind ||
			![
				'script',
				'style',
				'textarea',
				'title',
				'xmp',
				'iframe',
				'noembed',
				'noframes',
				'noscript',
				'plaintext'
			].includes(kind)
		)
			continue;
		if (kind === 'plaintext') break;

		const closing = new RegExp(`</${kind}\\s*>`, 'gi');
		closing.lastIndex = markup.lastIndex;
		const end = closing.exec(source);
		if (!end) return;
		const body = source.slice(markup.lastIndex, end.index);
		markup.lastIndex = closing.lastIndex;

		if ((kind !== 'style' && kind !== 'script') || !body.trim() || !isInlineCode(attributes, kind)) continue;
		(kind === 'style' ? css : javascript).push({ tag, body });
		const lineStart = source.lastIndexOf('\n', match.index - 1) + 1;
		const trailingLineBreak = /^[ \t]*\r?\n/.exec(source.slice(markup.lastIndex));
		const wholeLine = !source.slice(lineStart, match.index).trim() && trailingLineBreak;
		html.push(source.slice(position, wholeLine ? lineStart : match.index));
		position = markup.lastIndex + (wholeLine ? trailingLineBreak[0].length : 0);
	}
	if (!css.length && !javascript.length) return;
	html.push(source.slice(position));
	const markupView = html.join('');
	if (!markupView.trim()) return;
	return {
		html: markupView,
		css: joinEmbeddedCode(css, 'style'),
		javascript: joinEmbeddedCode(javascript, 'script')
	};
};
