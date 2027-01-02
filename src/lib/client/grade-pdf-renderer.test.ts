import { readFile } from 'node:fs/promises';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { StructTreeContent, StructTreeNode } from 'pdfjs-dist/types/src/display/api.js';
import { expect, it } from 'vitest';
import { renderGradePdf } from './grade-pdf.js';
import { renderStudentGradePdf } from './student-grade-pdf.js';

const fonts = async () => ({
	regular: await readFile(new URL(import.meta.resolve('pdfmake/fonts/Roboto/Roboto-Regular.ttf'))),
	bold: await readFile(new URL(import.meta.resolve('pdfmake/fonts/Roboto/Roboto-Medium.ttf')))
});

const nodes = (children: StructTreeNode['children']): StructTreeNode[] => children.filter((node) => 'role' in node);

async function inspectPdf(chunks: Uint8Array[]) {
	const task = getDocument({ data: new Uint8Array(Buffer.concat(chunks)) });
	try {
		const pdf = await task.promise;
		return await Promise.all(
			Array.from({ length: pdf.numPages }, async (_, index) => {
				const page = await pdf.getPage(index + 1);
				const tree = await page.getStructTree();
				const markedText = new Map<string, string>();
				const marks: (string | undefined)[] = [];
				for (const item of (await page.getTextContent({ includeMarkedContent: true })).items) {
					if ('str' in item) {
						const id = marks.at(-1);
						if (id) markedText.set(id, (markedText.get(id) ?? '') + item.str + (item.hasEOL ? ' ' : ''));
					} else if (item.type === 'endMarkedContent') marks.pop();
					else marks.push(item.id);
				}
				const value = (item: StructTreeNode | StructTreeContent): string =>
					'role' in item ? item.children.map(value).join(' ').trim() : (markedText.get(item.id)?.trim() ?? '');
				const document = nodes(tree.children)[0];
				expect(document?.role).toBe('Document');
				return nodes(document.children).map((child) => ({
					role: child.role,
					text: value(child),
					rows: nodes(child.children)
						.filter((row) => row.role === 'TR')
						.map((row) => nodes(row.children).map((cell) => [cell.role, cell.scope, value(cell)]))
				}));
			})
		);
	} finally {
		await task.destroy();
	}
}

const course = { moduleTitle: 'Cours fictif', className: 'Classe fictive', academicYear: '2026-2027' };

it('keeps class marks in student rows with result headers on each page', async () => {
	const students = Array.from({ length: 28 }, (_, index) => ({
		name: `Étudiant fictif ${index + 1}`,
		sectionMarks: [index === 1 ? null : 0],
		marks: [14]
	}));
	const pages = await inspectPdf(
		await renderGradePdf(
			{
				...course,
				exportedAt: '2026-12-10T00:00:00.000Z',
				sections: [{ title: 'Projet', weight: '100 %' }],
				results: ['Résultat final'],
				students
			},
			await fonts()
		)
	);
	expect(pages.length).toBeGreaterThan(1);
	const tables = pages.flat().filter(({ role }) => role === 'Table');
	for (const { rows } of tables)
		expect(rows[0]).toEqual([
			['TH', 'Column', 'Étudiant'],
			['TH', 'Column', 'Projet /20 100 %'],
			['TH', 'Column', 'Résultat final /20']
		]);
	expect(tables.flatMap(({ rows }) => rows.slice(1))).toEqual(
		students.map((student, index) => [
			['TH', 'Row', student.name],
			['TD', undefined, index === 1 ? 'En attente' : '0,0'],
			['TD', undefined, '14,0']
		])
	);
});

it('keeps the individual report under the student heading and associates scores with criteria', async () => {
	const pages = await inspectPdf(
		await renderStudentGradePdf(
			{
				...course,
				name: 'Étudiante fictive',
				sections: [
					{
						title: 'Projet',
						kind: 'project',
						status: 'graded',
						state: 'ready',
						mark: 15,
						rawMark: 15,
						penalty: 0,
						latenessDays: 0,
						latenessDecision: 'automatic',
						weight: '100 %',
						contributions: [],
						groups: [
							{
								title: 'Critères',
								lines: [
									{ label: 'Navigation', points: 15, maximum: 20 },
									{ label: 'Contraste', points: 0, maximum: 5 },
									{ label: 'Clavier', points: null, maximum: 5 }
								]
							}
						]
					}
				],
				results: [{ title: 'Résultat final', mark: 15 }]
			},
			await fonts()
		)
	);
	expect(pages[0][1]).toMatchObject({ role: 'H2', text: 'Étudiante fictive' });
	expect(pages.flat().find(({ role }) => role === 'Table')?.rows).toEqual([
		[
			['TH', 'Column', 'Critère'],
			['TH', 'Column', 'Obtenu'],
			['TH', 'Column', 'Maximum']
		],
		[
			['TH', 'Row', 'Navigation'],
			['TD', undefined, '15'],
			['TD', undefined, '20']
		],
		[
			['TH', 'Row', 'Contraste'],
			['TD', undefined, '0'],
			['TD', undefined, '5']
		],
		[
			['TH', 'Row', 'Clavier'],
			['TD', undefined, 'En attente'],
			['TD', undefined, '5']
		]
	]);
});
