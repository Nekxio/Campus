import { GradePdf, type GradePdfFonts } from './grade-pdf-renderer.js';
import type { StudentGradeExport } from '../domain/student-export.js';
import { assessmentStatusLabels } from '../domain/grading.js';
import { formatMark } from '../domain/grade-calculation.js';

export function renderStudentGradePdf(document: StudentGradeExport, fonts: GradePdfFonts) {
	const pdf = new GradePdf(fonts, `${document.moduleTitle} · Bilan individuel · ${document.name}`);
	const finalized = document.finalizedAt
		? ' · Résultats finalisés le ' +
			new Date(document.finalizedAt).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' })
		: '';
	pdf.text(document.moduleTitle, 'H1', 18, 8);
	pdf.text(document.name, 'H2', 14, 4);
	pdf.text(`${document.className} · ${document.academicYear}${finalized}`, 'P', 10, 18);
	for (const section of document.sections) {
		pdf.text(section.title, 'H3', 14, 5);
		pdf.text(`${assessmentStatusLabels[section.status]} · ${section.weight}`, 'P', 10, 6);
		if (section.status.startsWith('absent_'))
			pdf.text('Les points conservés sont exclus du calcul pendant cette absence.', 'P', 10, 6);
		for (const group of section.groups) {
			pdf.text(group.title, 'H4', 10, 4);
			pdf.table(
				['Critère', 'Obtenu', 'Maximum'],
				group.lines.map((line) => [
					line.label,
					line.points === null ? 'En attente' : String(line.points),
					String(line.maximum)
				]),
				[0, 65, 65],
				4
			);
			const complete = group.lines.every((line) => line.points !== null);
			const subtotal =
				section.kind === 'quiz'
					? `Moyenne des quiz : ${complete && group.lines.length ? formatMark(group.lines.reduce((sum, line) => sum + (20 * line.points!) / line.maximum, 0) / group.lines.length) + ' /20' : 'En attente'}`
					: `Sous-total : ${group.lines.reduce((sum, line) => sum + (line.points ?? 0), 0)} / ${group.lines.reduce((sum, line) => sum + line.maximum, 0)} points${complete ? '' : ' · incomplet'}`;
			pdf.text(subtotal, 'P', 10, 8);
		}
		pdf.text(
			`${section.title} · section sur 20 : ${section.mark === null ? 'En attente' : formatMark(section.mark) + ' /20'}`,
			'P',
			10,
			4,
			true
		);
		if (section.kind === 'project')
			pdf.text(
				section.latenessDecision === 'exempt'
					? 'Exception de retard accordée'
					: section.latenessDecision === 'refused'
						? 'Production explicitement non remise ou refusée : zéro'
						: `${section.latenessDays} jour${section.latenessDays > 1 ? 's' : ''} de retard · pénalité de −${formatMark(section.penalty)} /20`,
				'P',
				10,
				4
			);
		for (const contribution of section.contributions)
			pdf.text(
				`${contribution.title} : poids ${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(contribution.weight)} % · contribution ${formatMark(contribution.mark)} point(s) /20`,
				'P',
				10,
				6
			);
	}
	pdf.text('Résultats du module', 'H3', 14, 8);
	for (const result of document.results) pdf.text(`${result.title} : ${formatMark(result.mark)} /20`, 'P', 10, 5, true);
	return pdf.finish();
}

export async function downloadStudentGradePdf(document: StudentGradeExport) {
	const { downloadPdf, loadGradePdfFonts } = await import('./download-pdf.js');
	const filename =
		`bilan-${document.name}-${document.moduleTitle}`
			.normalize('NFD')
			.replace(/\p{Diacritic}/gu, '')
			.replace(/[^a-zA-Z0-9]+/g, '-')
			.slice(0, 140)
			.toLowerCase() + '.pdf';
	downloadPdf(await renderStudentGradePdf(document, await loadGradePdfFonts()), filename);
}
