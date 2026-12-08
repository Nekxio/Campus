import { calculateStudent } from '../domain/grade-calculation.js';
import { blankCorrection, type RubricDraft } from '../domain/grading.js';

export const simulateRubric = (rubric: RubricDraft, points: Record<string, number | undefined>) =>
	calculateStudent(rubric.assessments, rubric.results, {
		id: 'simulation',
		name: '',
		retiredScores: [],
		comment: { revision: 0, content: '' },
		corrections: rubric.assessments.map((assessment) => ({
			...blankCorrection(assessment.id, 0),
			status: 'graded',
			scores: assessment.lines.map((line) => ({ lineId: line.id, points: points[line.id] ?? null }))
		}))
	});
