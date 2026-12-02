import { describe, expect, it } from 'vitest';
import {
	anchorCourseMarkdown,
	parseCourseMarkdown,
	parseExerciseInstructions,
	parseExerciseProse,
	parseInlineExerciseText
} from './exercise-instructions.js';

describe('exercise instructions', () => {
	it.each(['bash', 'sh', 'shell'])('preserves copyable %s source while highlighting shell syntax', (language) => {
		const source = '# Inspect the sandbox\r\ncd "atelier démo"\r\nprintf \'%s\\n\' "$PWD"\r\n\n';
		const [part] = parseExerciseInstructions('```' + language + '\n' + source + '\n```');
		if (part.kind !== 'code') throw new Error('Expected a code block');
		expect(part.code).toBe(source);
		expect(part.tokens.map((token) => token.text).join('')).toBe(source);
		expect(part.tokens).toContainEqual({ kind: 'comment', text: '# Inspect the sandbox\r' });
		expect(part.tokens).toContainEqual({ kind: 'keyword', text: 'cd' });
		expect(part.tokens).toContainEqual({ kind: 'string', text: '"$PWD"' });
	});

	it('highlights Svelte runes without changing literal markup or indentation', () => {
		const source = '<script>\n\tlet visible = $state(false);\n</script>\n\n<p hidden={!visible}>Conseil</p>';
		const [part] = parseExerciseInstructions('```svelte\n' + source + '\n```');
		if (part.kind !== 'code') throw new Error('Expected a code block');
		expect(part.code).toBe(source);
		expect(part.tokens.map((token) => token.text).join('')).toBe(source);
		expect(part.tokens).toContainEqual({ kind: 'keyword', text: '$state' });
	});

	it('structures paragraphs, headings and lists while retaining authored line breaks', () => {
		expect(
			parseExerciseProse(
				'## À réaliser\r\n\r\nLisez le code.\r\nGardez les noms.\r\n\r\n- Première étape\r\n- Deuxième étape\r\n\r\n3. Vérifier\r\n4. Expliquer'
			)
		).toEqual([
			{ kind: 'heading', level: 2, text: 'À réaliser' },
			{ kind: 'paragraph', text: 'Lisez le code.\nGardez les noms.' },
			{ kind: 'list', ordered: false, start: 1, items: ['Première étape', 'Deuxième étape'] },
			{ kind: 'list', ordered: true, start: 3, items: ['Vérifier', 'Expliquer'] }
		]);
	});

	it('keeps HTML and incomplete markup as text instead of interpreting it', () => {
		expect(parseExerciseProse('<img src=x onerror=alert(1)>\n#\n-')).toEqual([
			{ kind: 'paragraph', text: '<img src=x onerror=alert(1)>\n#\n-' }
		]);
		expect(parseExerciseProse('  \n\n')).toEqual([]);
		expect(parseInlineExerciseText('**incomplete and `unfinished')).toEqual([
			{ kind: 'text', text: '**incomplete and `unfinished' }
		]);
	});

	it('distinguishes emphasis from literal code', () => {
		expect(parseInlineExerciseText('Vérifiez **le résultat** avec `**literal**`.')).toEqual([
			{ kind: 'text', text: 'Vérifiez ' },
			{ kind: 'strong', text: 'le résultat' },
			{ kind: 'text', text: ' avec ' },
			{ kind: 'code', text: '**literal**' },
			{ kind: 'text', text: '.' }
		]);
	});

	it('identifies a table between paragraphs and keeps escaped pipes in their cells', () => {
		expect(
			parseExerciseProse(
				'Avant.\r\n| **Activité** | Charge |\r\n| :--- | ---: |\r\n| Accueil \\| suivi | 2 h |\r\n| Tests | |\r\nAprès.'
			)
		).toEqual([
			{ kind: 'paragraph', text: 'Avant.' },
			{
				kind: 'table',
				columns: [
					{ text: '**Activité**', align: 'left' },
					{ text: 'Charge', align: 'right' }
				],
				rows: [
					['Accueil | suivi', '2 h'],
					['Tests', '']
				]
			},
			{ kind: 'paragraph', text: 'Après.' }
		]);
	});

	it('recognizes tables without outer pipes and retains prose with incomplete separators', () => {
		expect(parseExerciseProse('Étape | État\n--- | :---:\nTest | Prêt')).toEqual([
			{
				kind: 'table',
				columns: [
					{ text: 'Étape', align: 'start' },
					{ text: 'État', align: 'center' }
				],
				rows: [['Test', 'Prêt']]
			}
		]);
		const incomplete = '| Ne pas | perdre |\n| --- |\n| le texte | ici |';
		expect(parseExerciseProse(incomplete)).toEqual([{ kind: 'paragraph', text: incomplete }]);
	});

	it('links public HTTPS destinations with their authored label and keeps inline code literal', () => {
		const href = 'https://example.org/trame_(S1)?version=2#debut';
		expect(parseInlineExerciseText(`Ouvrir [la trame](${href}), puis \`[exemple](https://example.org)\`.`)).toEqual([
			{ kind: 'text', text: 'Ouvrir ' },
			{ kind: 'link', text: 'la trame', href },
			{ kind: 'text', text: ', puis ' },
			{ kind: 'code', text: '[exemple](https://example.org)' },
			{ kind: 'text', text: '.' }
		]);
	});

	it('marks an internal anchor for the current course to resolve', () => {
		expect(parseInlineExerciseText('[le document](#debut)')).toEqual([
			{ kind: 'reference', href: '#debut', text: 'le document' }
		]);
	});

	it.each(['../documents/trame.md', '/consignes', 'http://example.org/doc', 'https://lecteur@example.org'])(
		'keeps only the label for a destination outside the external link contract (%s)',
		(href) => {
			expect(parseInlineExerciseText(`[le document](${href})`)).toEqual([{ kind: 'text', text: 'le document' }]);
		}
	);

	it('separates inline code and preserves unmatched backticks as text', () => {
		expect(parseInlineExerciseText('Use `count` and `double`, then keep `unfinished.')).toEqual([
			{ kind: 'text', text: 'Use ' },
			{ kind: 'code', text: 'count' },
			{ kind: 'text', text: ' and ' },
			{ kind: 'code', text: 'double' },
			{ kind: 'text', text: ', then keep `unfinished.' }
		]);
	});
	it('keeps ordinary instructions unchanged when there is no complete code block', () => {
		const text = 'Read this example:\n```svelte\n<script>\n';
		expect(parseExerciseInstructions(text)).toEqual([{ kind: 'text', text }]);
	});

	it('separates multiple fenced examples from the surrounding text', () => {
		const parts = parseExerciseInstructions(
			'Before\n\n```svelte\n<script>\n  let name = "Ada";\n</script>\n```\n\nBetween\n\n```text\n<safe>\n```\n\nAfter'
		);
		expect(parts.map((part) => part.kind)).toEqual(['text', 'code', 'text', 'code', 'text']);
		expect(parts[0]).toEqual({ kind: 'text', text: 'Before\n\n' });
		expect(parts[2]).toEqual({ kind: 'text', text: '\n\nBetween\n\n' });
		expect(parts[4]).toEqual({ kind: 'text', text: '\n\nAfter' });
		const first = parts[1];
		if (first?.kind !== 'code') throw new Error('Expected a code block');
		expect(first.language).toBe('svelte');
		expect(first.tokens.map((token) => token.text).join('')).toBe('<script>\n  let name = "Ada";\n</script>');
		expect(first.tokens).toContainEqual({ kind: 'keyword', text: 'let' });
		expect(first.tokens).toContainEqual({ kind: 'string', text: '"Ada"' });
		const second = parts[3];
		if (second?.kind !== 'code') throw new Error('Expected a code block');
		expect(second.tokens).toEqual([{ kind: 'plain', text: '<safe>' }]);
	});

	it('preserves multiline comments and does not interpret code as HTML', () => {
		const parts = parseExerciseInstructions('```svelte\n<!-- first\nsecond -->\n<img src=x onerror=alert(1)>\n```');
		const code = parts[0];
		if (code?.kind !== 'code') throw new Error('Expected a code block');
		expect(code.tokens[0]).toEqual({ kind: 'comment', text: '<!-- first\nsecond -->' });
		expect(code.tokens.map((token) => token.text).join('')).toContain('<img src=x onerror=alert(1)>');
	});
});

describe('course code tabs', () => {
	const fence = (info: string, source: string) => ['```' + info, source, '```'].join('\n');

	it('provides HTML, CSS and JavaScript views while retaining the exact standalone file', () => {
		const source = [
			'<!doctype html>',
			'<html><head><style>p { color: red; }</style></head>',
			'<body><p>Example</p><script>let first = 1;</script>',
			'<script type="module">let second = 2;</script></body></html>',
			''
		].join('\r\n');
		expect(parseCourseMarkdown(fence('html', source))).toMatchObject([
			{
				kind: 'code-group',
				layout: 'html',
				panels: [
					{
						language: 'html',
						code: '<!doctype html>\r\n<html><head></head>\r\n<body><p>Example</p>\r\n</body></html>\r\n'
					},
					{ language: 'css', code: 'p { color: red; }' },
					{
						language: 'javascript',
						code: '// <script> (1)\nlet first = 1;\n\n// <script type="module"> (2)\nlet second = 2;'
					},
					{ language: 'html', code: source }
				]
			}
		]);
	});

	it('leaves external scripts, data and literal tag examples in the markup', () => {
		const source = [
			'<div data-example="<script>literal</script>">Example</div>',
			'<!-- <style>literal</style> -->',
			'<textarea><script>literal</script></textarea>',
			'<script src="/shared.js"></script>',
			'<script type="application/json">{"key": "data"}</script>'
		].join('\n');
		const inline = '<script data-note=src>let count = 0;</script>';
		expect(parseCourseMarkdown(fence('html', source + inline))).toMatchObject([
			{
				kind: 'code-group',
				panels: [{ code: source }, { language: 'javascript', code: 'let count = 0;' }, { code: source + inline }]
			}
		]);
	});

	it('keeps an HTML fence with only a script in one block', () => {
		const code = '<script>console.log(1);</script>';
		expect(parseCourseMarkdown(fence('html', code))).toMatchObject([{ kind: 'code', code }]);
	});

	it('groups adjacent named files by path and keeps the code within a Svelte file together', () => {
		const page = '<script lang="ts">let count = $state(0);</script>\n<button>{count}</button>';
		const markup = [
			fence('svelte src/routes/+page.svelte', page),
			fence('ts src/routes/+page.ts', 'export const prerender = true;'),
			fence('ts src/lib/config.ts', 'export const limit = 3;')
		].join('\n\n');
		expect(parseCourseMarkdown(markup)).toMatchObject([
			{
				kind: 'code-group',
				layout: 'files',
				panels: [
					{ filename: 'src/routes/+page.svelte', code: page },
					{ filename: 'src/routes/+page.ts', code: 'export const prerender = true;' },
					{ filename: 'src/lib/config.ts', code: 'export const limit = 3;' }
				]
			}
		]);
	});

	it('keeps commands, unresolved markup, and separate examples as individual blocks', () => {
		const text = [
			fence('sh', 'npm ci\nnpm run api'),
			fence('html', '<p>Example</p><script>Unfinished'),
			fence('html index.html', '<style>p { color: red; }</style><p>Example</p>'),
			'Another example',
			fence('ts config.ts', 'const count = 2;')
		].join('\n\n');
		expect(parseCourseMarkdown(text).filter((block) => block.kind !== 'spacing')).toMatchObject([
			{ kind: 'code', language: 'sh' },
			{ kind: 'code', language: 'html' },
			{ kind: 'code', filename: 'index.html' },
			{ kind: 'paragraph', text: 'Another example' },
			{ kind: 'code', filename: 'config.ts' }
		]);
	});
});

it('assigns unique heading anchors across Markdown blocks while reserving authored IDs', () => {
	const documents = anchorCourseMarkdown(
		'## Détails\n\n## Préparation',
		'## Consigne {#details}\n\n## **Préparation**'
	);
	expect(
		documents.map((document) => document.flatMap((block) => (block.kind === 'heading' ? [block.anchor] : [])))
	).toEqual([
		['details-1', 'preparation'],
		['details', 'preparation-1']
	]);
});
