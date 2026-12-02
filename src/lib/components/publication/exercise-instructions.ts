import { externalLinkSchema } from '#lib/domain/contracts.js';
import { splitHtmlCode } from './html-code.js';

type CodeToken = {
	kind: 'plain' | 'tag' | 'keyword' | 'string' | 'comment' | 'number';
	text: string;
};

export type CourseCodePart = {
	kind: 'code';
	language: string;
	filename?: string;
	code: string;
	tokens: CodeToken[];
};
export type CourseCodeGroup = { kind: 'code-group'; layout: 'html' | 'files'; panels: CourseCodePart[] };
type InstructionPart = { kind: 'text'; text: string } | CourseCodePart;
type InlinePart =
	| { kind: 'text' | 'code' | 'strong'; text: string }
	| { kind: 'link'; text: string; href: string }
	| { kind: 'reference'; text: string; href: string };
export type CourseTable = {
	kind: 'table';
	columns: { text: string; align: 'start' | 'left' | 'center' | 'right' }[];
	rows: string[][];
	stacked?: boolean;
};
type ProseBlock =
	| { kind: 'paragraph'; text: string }
	| { kind: 'heading'; level: number; text: string; anchor?: string }
	| { kind: 'list'; ordered: boolean; start: number; items: string[] }
	| CourseTable;
export type CourseBlock = ProseBlock | CourseCodePart | CourseCodeGroup | { kind: 'spacing'; text: string };

const tokenPattern =
	/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|<\/?[a-zA-Z][\w.-]*|\/?>|\$(?:props|state|derived|effect|bindable|inspect)\b|\b(?:let|const|var|function|return|export|import|from|if|else|each|as|true|false|null|undefined|new|class|await|async)\b|\b\d+(?:\.\d+)?\b/g;
const keywordPattern =
	/^(?:\$(?:props|state|derived|effect|bindable|inspect)|let|const|var|function|return|export|import|from|if|else|each|as|true|false|null|undefined|new|class|await|async)$/;
const shellTokenPattern =
	/(?<!\S)#[^\n]*|"(?:\\.|[^"\\])*"|'[^']*'|\$\{[^}]*\}|\$[a-zA-Z_][\w]*|\b(?:if|then|else|elif|fi|for|in|do|done|case|esac|while|function|export|printf|echo|cd|pwd|ls|mkdir|cat|sed|grep|diff|wc|test|true|false)\b|\b\d+\b/g;
const shellLanguages = new Set(['bash', 'sh', 'shell']);
const supportedLanguages = new Set(['svelte', 'html', 'javascript', 'js', 'typescript', 'ts']);

export const parseInlineExerciseText = (text: string): InlinePart[] => {
	const parts: InlinePart[] = [];
	let position = 0;
	const markup =
		/`([^`\n]+)`|\*\*([^*\n]+)\*\*|(?<!!)\[([^\n[\]]+)\]\(([^()\s]*(?:\([^()\s]*\)[^()\s]*)*)\)|^[ \t]*(https:\/\/[^\s<>]+)[ \t]*$/gm;
	for (const match of text.matchAll(markup)) {
		if (match.index > position) parts.push({ kind: 'text', text: text.slice(position, match.index) });
		const [, code, emphasis, label, target, bareUrl] = match;
		if (label !== undefined || bareUrl) {
			const link = externalLinkSchema.safeParse(bareUrl ?? target);
			const text = label ?? bareUrl;
			if (link.success) parts.push({ kind: 'link', text, href: link.data });
			else if (target?.startsWith('#') || target?.startsWith('?tab='))
				parts.push({ kind: 'reference', text, href: target });
			else parts.push({ kind: 'text', text });
		} else {
			parts.push(code === undefined ? { kind: 'strong', text: emphasis } : { kind: 'code', text: code });
		}
		position = match.index + match[0].length;
	}
	if (position < text.length || parts.length === 0) {
		parts.push({ kind: 'text', text: text.slice(position) });
	}
	return parts;
};

const tableCells = (line: string) => {
	const trimmed = line.trim();
	if (!trimmed.includes('|')) return [];
	const cells: string[] = [];
	let cell = '';
	let separator = false;
	for (let index = 0; index < trimmed.length; index++) {
		const character = trimmed[index];
		const next = trimmed[index + 1];
		separator = character === '|';
		if (character === '\\' && (next === '|' || next === '\\')) {
			cell += next;
			index++;
		} else if (separator) {
			if (index !== 0) cells.push(cell.trim());
			cell = '';
		} else {
			cell += character;
		}
	}
	if (!separator) cells.push(cell.trim());
	return cells;
};

const tableHeader = (header: string, next: string | undefined): CourseTable | undefined => {
	if (!next?.includes('-') || !header.includes('|')) return;
	const markers = tableCells(next);
	const headings = tableCells(header);
	if (!markers.length || headings.length !== markers.length || markers.some((marker) => !/^:?-+:?$/.test(marker)))
		return;
	const columns = headings.map((text, index): CourseTable['columns'][number] => {
		const marker = markers[index];
		if (marker.startsWith(':')) return { text, align: marker.endsWith(':') ? 'center' : 'left' };
		return { text, align: marker.endsWith(':') ? 'right' : 'start' };
	});
	return { kind: 'table', columns, rows: [] };
};

export const parseExerciseProse = (text: string): ProseBlock[] => {
	const blocks: ProseBlock[] = [];
	let current: ProseBlock | undefined;
	const lines = text.split(/\r?\n/);
	for (let index = 0; index < lines.length; index++) {
		const line = lines[index];
		if (!line.trim()) {
			current = undefined;
			continue;
		}
		const table = tableHeader(line, lines[index + 1]);
		if (table) {
			blocks.push(table);
			index++;
			while (index + 1 < lines.length) {
				const row = tableCells(lines[index + 1]);
				if (row.length !== table.columns.length) break;
				table.rows.push(row);
				index++;
			}
			current = undefined;
			continue;
		}
		const heading = /^(#{1,6})[ \t]+(.+)$/.exec(line);
		const item = /^[ \t]*(?:[-*+]|(\d{1,9})[.)])[ \t]+(.+)$/.exec(line);
		if (heading) {
			const anchored = /^(.*?)[ \t]+\{#([a-z][a-z0-9-]{0,95})\}[ \t]*$/.exec(heading[2]);
			blocks.push({
				kind: 'heading',
				level: heading[1].length,
				text: anchored?.[1] ?? heading[2],
				...(anchored ? { anchor: anchored[2] } : {})
			});
			current = undefined;
		} else if (item) {
			const ordered = item[1] !== undefined;
			if (current?.kind !== 'list' || current.ordered !== ordered) {
				current = { kind: 'list', ordered, start: ordered ? Number(item[1]) : 1, items: [] };
				blocks.push(current);
			}
			current.items.push(item[2]);
		} else if (current?.kind === 'paragraph') {
			current.text += `\n${line}`;
		} else {
			current = { kind: 'paragraph', text: line };
			blocks.push(current);
		}
	}
	return blocks;
};

const highlightCode = (code: string, language: string): CodeToken[] => {
	const shell = shellLanguages.has(language.toLowerCase());
	if (!shell && !supportedLanguages.has(language.toLowerCase())) return [{ kind: 'plain', text: code }];
	const tokens: CodeToken[] = [];
	let position = 0;
	for (const match of code.matchAll(shell ? shellTokenPattern : tokenPattern)) {
		if (match.index > position) tokens.push({ kind: 'plain', text: code.slice(position, match.index) });
		const text = match[0];
		const kind: CodeToken['kind'] =
			(shell && text.startsWith('#')) || text.startsWith('<!--') || text.startsWith('/*') || text.startsWith('//')
				? 'comment'
				: text.startsWith('"') || text.startsWith("'")
					? 'string'
					: keywordPattern.test(text) || (shell && !/^\d/.test(text))
						? 'keyword'
						: /^\d/.test(text)
							? 'number'
							: 'tag';
		tokens.push({ kind, text });
		position = match.index + text.length;
	}
	if (position < code.length) tokens.push({ kind: 'plain', text: code.slice(position) });
	return tokens;
};

export const createCourseCodePart = (code: string, language: string, filename?: string): CourseCodePart => ({
	kind: 'code',
	language,
	...(filename ? { filename } : {}),
	code,
	tokens: highlightCode(code, language)
});

export const getCourseCode = (part: CourseCodePart): CourseCodePart | CourseCodeGroup => {
	if (part.filename || part.language.toLowerCase() !== 'html') return part;
	const split = splitHtmlCode(part.code);
	if (!split) return part;
	const panels = [createCourseCodePart(split.html, 'html')];
	if (split.css) panels.push(createCourseCodePart(split.css, 'css'));
	if (split.javascript) panels.push(createCourseCodePart(split.javascript, 'javascript'));
	panels.push(part);
	return { kind: 'code-group', layout: 'html', panels };
};

export const parseExerciseInstructions = (instructions: string): InstructionPart[] => {
	const parts: InstructionPart[] = [];
	const fences = /^```([\w+-]*)(?:[ \t]+([\w.+-]+(?:\/[\w.+-]+)*))?[ \t]*\r?\n([\s\S]*?)\r?\n```[ \t]*$/gm;
	let position = 0;
	for (const match of instructions.matchAll(fences)) {
		if (match.index > position) parts.push({ kind: 'text', text: instructions.slice(position, match.index) });
		const [, language, filename, code] = match;
		parts.push(createCourseCodePart(code, language, filename));
		position = match.index + match[0].length;
	}
	if (position < instructions.length || parts.length === 0) {
		parts.push({ kind: 'text', text: instructions.slice(position) });
	}
	return parts;
};

export const parseCourseMarkdown = (text: string): CourseBlock[] => {
	const parts = parseExerciseInstructions(text);
	const blocks: CourseBlock[] = [];
	for (let index = 0; index < parts.length; index++) {
		const part = parts[index];
		if (part.kind === 'text') {
			blocks.push(
				...part.text
					.split(/(\r?\n[ \t]*\r?\n(?:[ \t]*\r?\n)*)/)
					.flatMap((chunk, index): CourseBlock[] =>
						index % 2 === 0 ? parseExerciseProse(chunk) : [{ kind: 'spacing', text: chunk }]
					)
			);
			continue;
		}
		if (!part.filename) {
			blocks.push(getCourseCode(part));
			continue;
		}
		const panels = [part];
		const filenames = new Set([part.filename]);
		while (index + 1 < parts.length) {
			const separator = parts[index + 1];
			const separated = separator.kind === 'text' && !separator.text.trim();
			const nextIndex = index + (separated ? 2 : 1);
			const next = parts[nextIndex];
			if (next?.kind !== 'code' || !next.filename || filenames.has(next.filename)) break;
			panels.push(next);
			filenames.add(next.filename);
			index = nextIndex;
		}
		blocks.push(panels.length > 1 ? { kind: 'code-group', layout: 'files', panels } : part);
	}
	return blocks;
};

export const anchorCourseMarkdown = (...texts: string[]) => {
	const documents = texts.map(parseCourseMarkdown);
	const reserved = new Set(
		documents.flatMap((document) =>
			document.flatMap((block) => (block.kind === 'heading' && block.anchor ? [block.anchor] : []))
		)
	);
	const rendered = new Set<string>();

	return documents.map((document) =>
		document.map((block): CourseBlock => {
			if (block.kind !== 'heading') return block;
			if (block.anchor && !rendered.has(block.anchor)) {
				rendered.add(block.anchor);
				return block;
			}
			const base =
				block.anchor ??
				parseInlineExerciseText(block.text)
					.map(({ text }) => text)
					.join('')
					.normalize('NFD')
					.replace(/\p{Diacritic}/gu, '')
					.toLowerCase()
					.replace(/[^a-z0-9]+/g, '-')
					.replace(/^[^a-z]+/, '')
					.slice(0, 96)
					.replace(/-+$/, '');
			if (!base) return block;
			let anchor = base;
			for (let index = 1; reserved.has(anchor) || rendered.has(anchor); index++) {
				const suffix = '-' + index;
				anchor = base.slice(0, 96 - suffix.length) + suffix;
			}
			rendered.add(anchor);
			return { ...block, anchor };
		})
	);
};
