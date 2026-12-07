import { z } from 'zod';
import { assessmentStatusSchema } from '#lib/domain/contracts.js';
import { calculateAssessment, formatMark } from '#lib/domain/grade-calculation.js';
import { blankCorrection, type RubricAssessment } from '#lib/domain/grading.js';
import {
	oralSaveOutcome,
	type OralGradeCommand,
	type OralStudent,
	type OralWorkspaceData
} from '#lib/domain/oral-defense.js';
import { correctionPayload, previewCorrection, type AssessmentInput } from './correction-form.js';
import { scoreDraftSummary, scoreInputError } from './score-draft.js';

type PassageSource = Pick<OralWorkspaceData, 'assessment' | 'participants' | 'contextRevision' | 'rubricRevision'>;
const draftSchema = z.strictObject({
	students: z.array(
		z.strictObject({
			studentId: z.string(),
			status: assessmentStatusSchema,
			observation: z.string().max(10000, 'Limitez l’observation à 10 000 caractères.'),
			reviewed: z.boolean(),
			scores: z.array(z.strictObject({ lineId: z.string(), points: z.string() }))
		})
	)
});
export type OralDraft = z.infer<typeof draftSchema>;
export type StudentDraft = OralDraft['students'][number];
const studentDraft = (assessment: RubricAssessment, student: OralStudent): StudentDraft => {
	const scores = new Map(student.scores.map((score) => [score.lineId, score.points]));
	return {
		studentId: student.id,
		status: student.status,
		observation: student.observation,
		reviewed: false,
		scores: assessment.lines.map((line) => ({
			lineId: line.id,
			points: scores.get(line.id)?.toString() ?? ''
		}))
	};
};
export const makeOralDraft = ({ assessment, participants }: PassageSource): OralDraft => ({
	students: participants.map((student) => studentDraft(assessment, student))
});
const asAssessmentInput = (assessment: RubricAssessment, student: StudentDraft): AssessmentInput => ({
	assessmentId: assessment.id,
	status: student.status,
	submissionUrl: '',
	submittedAt: '',
	latenessDecision: 'automatic',
	scores: student.scores
});
export const oralProgress = (assessment: RubricAssessment, student: StudentDraft) => {
	const input = asAssessmentInput(assessment, student);
	const preview = previewCorrection(
		{ ...input, status: student.status === 'to_evaluate' ? 'graded' : student.status },
		0
	);
	const grade = calculateAssessment(assessment, preview);
	return {
		label: scoreDraftSummary(assessment, input),
		mark: grade.state === 'ready' ? formatMark(grade.mark) : null,
		ready: grade.state === 'ready' && !student.status.startsWith('absent_')
	};
};

export const needsOralReview = (saved: OralStudent, student: StudentDraft) =>
	saved.needsReview && saved.status === 'graded' && student.status === 'graded';
const hasChanges = (saved: OralStudent, student: StudentDraft) => {
	if (
		(needsOralReview(saved, student) && student.reviewed) ||
		saved.status !== student.status ||
		saved.observation !== student.observation
	)
		return true;
	if (student.status.startsWith('absent_')) return false;
	const scores = new Map(saved.scores.map((score) => [score.lineId, score.points]));
	return student.scores.some((score) => score.points !== (scores.get(score.lineId)?.toString() ?? ''));
};

export const makeOralDraftSchema = (source: () => PassageSource) =>
	draftSchema.superRefine((draft, ctx) => {
		const { assessment, participants } = source();
		for (const [index, student] of draft.students.entries()) {
			const saved = participants.find((person) => person.id === student.studentId);
			if (!saved || !hasChanges(saved, student) || student.status.startsWith('absent_')) continue;
			if (needsOralReview(saved, student) && !student.reviewed)
				ctx.addIssue({
					code: 'custom',
					path: ['students', index, 'reviewed'],
					message: 'Confirmez la vérification du barème ou choisissez À évaluer.'
				});
			if (student.status === 'graded' && !assessment.lines.length)
				ctx.addIssue({
					code: 'custom',
					path: ['students', index, 'status'],
					message: 'Ajoutez un critère au barème pour valider la note.'
				});
			for (const [lineIndex, score] of student.scores.entries()) {
				const line = assessment.lines.find((item) => item.id === score.lineId);
				if (!line) continue;
				const error =
					scoreInputError(score.points, line.maxPoints) ??
					(student.status === 'graded' && !score.points.trim() ? 'Complétez ce critère ou choisissez À évaluer.' : '');
				if (error)
					ctx.addIssue({ code: 'custom', path: ['students', index, 'scores', lineIndex, 'points'], message: error });
			}
		}
	});

export const buildOralCommand = (source: PassageSource, draft: OralDraft, requestId: string): OralGradeCommand => ({
	requestId,
	contextRevision: source.contextRevision,
	rubricRevision: source.rubricRevision,
	students: draft.students.flatMap((student) => {
		const saved = source.participants.find((person) => person.id === student.studentId);
		if (!saved || !hasChanges(saved, student)) return [];
		const input = asAssessmentInput(source.assessment, student);
		const scores = correctionPayload(input, source.rubricRevision, {
			...blankCorrection(source.assessment.id, source.rubricRevision),
			scores: saved.scores
		}).scores;
		return [
			{
				studentId: student.studentId,
				expectedRevision: saved.revision,
				status: student.status,
				scores,
				...(needsOralReview(saved, student) && student.reviewed ? { reviewed: true as const } : {}),
				...(student.observation !== saved.observation ? { observation: student.observation } : {})
			}
		];
	})
});
export const oralOutcomeNames = (participants: OralStudent[], changes: OralGradeCommand['students']) => {
	const names: Record<ReturnType<typeof oralSaveOutcome>, string[]> = {
		graded: [],
		drafts: [],
		absent: [],
		updated: []
	};
	for (const row of changes) {
		const previous = participants.find((student) => student.id === row.studentId);
		if (previous) names[oralSaveOutcome(row.status, previous)].push(previous.name);
	}
	return names;
};
export const applyCommonScore = (draft: OralDraft, lineId: string, points: string) => {
	const studentIds: string[] = [];
	const students = draft.students.map((student) => {
		if (
			student.status.startsWith('absent_') ||
			!student.scores.some((score) => score.lineId === lineId && score.points === '')
		)
			return student;
		studentIds.push(student.studentId);
		return {
			...student,
			scores: student.scores.map((score) => (score.lineId === lineId ? { ...score, points } : score))
		};
	});
	return { draft: { students }, studentIds };
};

export type ReconciliationChoices = Record<string, 'local' | 'saved'>;
type FieldConflict = { key: string; student: string; field: string; local: string; saved: string; retired: boolean };
export const reconcileOralDraft = (
	original: PassageSource,
	local: OralDraft,
	latest: PassageSource,
	choices: ReconciliationChoices = {}
) => {
	const conflicts: FieldConflict[] = [];
	const draft = makeOralDraft(latest);
	for (const [index, row] of draft.students.entries()) {
		const before = original.participants.find((person) => person.id === row.studentId);
		const edited = local.students.find((person) => person.studentId === row.studentId);
		if (!before || !edited) continue;
		const previous = studentDraft(original.assessment, before);
		row.reviewed =
			edited.reviewed &&
			latest.rubricRevision === original.rubricRevision &&
			latest.participants[index].revision === before.revision;
		const merge = <T extends string>(
			fieldId: string,
			field: string,
			initial: T,
			value: T,
			saved: T,
			forceReview = false
		): T => {
			if (!forceReview && value === initial) return saved;
			if (!forceReview && (saved === initial || saved === value)) return value;
			const key = `${row.studentId}:${fieldId}`;
			conflicts.push({ key, student: before.name, field, local: value, saved, retired: false });
			return choices[key] === 'saved' ? saved : value;
		};
		const newAbsence =
			row.status.startsWith('absent_') &&
			!edited.status.startsWith('absent_') &&
			edited.scores.some(
				(score) => score.points !== previous.scores.find((old) => old.lineId === score.lineId)?.points
			);
		row.status = merge('status', 'Statut', previous.status, edited.status, row.status, newAbsence);
		row.observation = merge(
			'observation',
			'Observation privée',
			previous.observation,
			edited.observation,
			row.observation
		);
		for (const [index, score] of row.scores.entries()) {
			const old = previous.scores.find((item) => item.lineId === score.lineId);
			const input = edited.scores.find((item) => item.lineId === score.lineId);
			if (old && input)
				score.points = merge(
					score.lineId,
					latest.assessment.lines[index].label,
					old.points,
					input.points,
					score.points
				);
		}
		for (const score of edited.scores) {
			if (
				row.scores.some((item) => item.lineId === score.lineId) ||
				score.points === previous.scores.find((item) => item.lineId === score.lineId)?.points
			)
				continue;
			const key = `${row.studentId}:${score.lineId}`;
			conflicts.push({
				key,
				student: before.name,
				field: original.assessment.lines.find((line) => line.id === score.lineId)?.label ?? 'Critère retiré',
				local: score.points,
				saved: 'Critère retiré',
				retired: true
			});
		}
	}
	return { draft, conflicts };
};
