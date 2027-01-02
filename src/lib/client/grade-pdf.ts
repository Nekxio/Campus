import { GradePdf, type GradePdfFonts } from './grade-pdf-renderer.js';
import type { FinalGradeExport } from '../domain/grade-export.js';
import { formatMark } from '../domain/grade-calculation.js';

export function gradePdfFilename(document: FinalGradeExport) {
	const slug = [document.moduleTitle, document.className, document.academicYear]
		.join('-')
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.replace(/[^a-zA-Z0-9]+/g, '-')
		.replace(/^-|-$/g, '')
		.toLowerCase()
		.slice(0, 140);
	return `notes-${slug || 'module'}-${document.exportedAt.slice(0, 10)}.pdf`;
}

export function renderGradePdf(document: FinalGradeExport, fonts: GradePdfFonts) {
	const pdf = new GradePdf(
		fonts,
		`${document.moduleTitle} · Grille de résultats`,
		`${document.moduleTitle} · ${document.className} · ${document.academicYear}`
	);
	const headers = [
		...(document.sections ?? []).map((section) => `${section.title} /20\n${section.weight}`),
		...document.results.map((title) => `${title} /20`)
	];
	const roster = document.students.map((student) => ({
		name: student.name,
		marks: [...(student.sectionMarks ?? []), ...student.marks].map((mark) =>
			mark === null ? 'En attente' : formatMark(mark)
		)
	}));
	const finalized = document.finalizedAt
		? ' · Résultats finalisés le ' +
			new Date(document.finalizedAt).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' })
		: '';
	// Repeat the full roster for each group of columns rather than shrink 100 results to illegibility.
	const columnsPerTable = 5;
	for (let start = 0; start < headers.length; start += columnsPerTable) {
		if (start) pdf.newPage();
		const end = start + columnsPerTable;
		const titles = headers.slice(start, end);
		pdf.text(document.moduleTitle, start ? 'H2' : 'H1', 18, 6);
		pdf.text(`${document.className} · ${document.academicYear}`, 'P', 11, 4);
		pdf.text(`Grille complète · ${document.students.length} étudiants${finalized}`, 'P', 10, 16);
		pdf.table(
			['Étudiant', ...titles],
			roster.map(({ name, marks }) => [name, ...marks.slice(start, end)]),
			[180, ...titles.map(() => 0)],
			8
		);
	}
	return pdf.finish();
}

export async function downloadGradePdf(document: FinalGradeExport) {
	const { downloadPdf, loadGradePdfFonts } = await import('./download-pdf.js');
	downloadPdf(await renderGradePdf(document, await loadGradePdfFonts()), gradePdfFilename(document));
}
