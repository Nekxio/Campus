import type { CorrectionRecord, RubricAssessment } from '#lib/domain/grading.js';
import { calculateAssessment, formatMark } from '#lib/domain/grade-calculation.js';
import type { GradePolicy } from '#lib/domain/grade-policy.js';

export function assessmentFeedback(
	assessment: RubricAssessment,
	correction?: CorrectionRecord,
	dueAt?: string,
	policy?: GradePolicy
) {
	if (
		!correction ||
		correction.assessmentId !== assessment.id ||
		correction.status !== 'graded' ||
		correction.needsReview ||
		(assessment.kind === 'project' && correction.latenessDecision === 'refused')
	)
		return null;
	const grade = calculateAssessment(assessment, correction, dueAt, policy);
	if (grade.state !== 'ready') return null;
	const scores = new Map(correction.scores.map((s) => [s.lineId, s.points]));
	const earned: string[] = [];
	const remaining: string[] = [];
	for (const line of assessment.lines) {
		const points = scores.get(line.id);
		const label = `• ${line.label} · ${points}/${line.maxPoints}`;
		if (assessment.kind === 'quiz' || points === line.maxPoints) earned.push(label);
		else remaining.push(line.description.trim() ? label + '\n  ' + line.description.trim() : label);
	}
	const sections = [
		assessment.title + (assessment.purpose === 'graded' ? ` · ${formatMark(grade.mark)}/20` : ' · Évaluation formative')
	];
	if (grade.penalty && assessment.purpose === 'graded')
		sections.push(
			`Avant pénalité de retard · ${formatMark(grade.rawMark)}/20. Retard de ${grade.latenessDays} jour${grade.latenessDays > 1 ? 's' : ''}.`
		);
	if (earned.length)
		sections.push(
			[assessment.kind === 'quiz' ? 'Résultats par quiz' : 'Critères entièrement validés', ...earned].join('\n')
		);
	if (remaining.length) sections.push(['Critères à retravailler', ...remaining].join('\n'));
	return sections.join('\n\n');
}
