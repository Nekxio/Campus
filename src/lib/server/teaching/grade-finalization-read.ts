import { error } from '@sveltejs/kit';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { jsonIdSet } from '../db/batches.js';
import type { Database } from '../db/index.js';
import { gradeFinalizations, finalizedStudentGrades } from '../db/grading-finalization.schema.js';
import { students, teachingContexts, semesterComments } from '../db/teaching.schema.js';
import type { StudentGrading } from '../../domain/grading.js';

type Reader = Pick<Database, 'select'>;
type FrozenStudentRow = {
	id: string;
	name: string;
	snapshot: Pick<typeof finalizedStudentGrades.$inferSelect, 'name' | 'corrections' | 'calculation'> | null;
};

export const requireFrozenGradeState = (state: typeof gradeFinalizations.$inferSelect | undefined) => {
	if (!state?.rubric || !state.finalizedAt || state.engine !== 1)
		error(409, 'Le référentiel finalisé est indisponible. Actualisez la notation.');
	return { contextId: state.contextId, rubric: state.rubric, finalizedAt: state.finalizedAt, revision: state.revision };
};

export const projectFrozenGrades = (
	state: ReturnType<typeof requireFrozenGradeState>,
	rows: FrozenStudentRow[],
	comments: Pick<typeof semesterComments.$inferSelect, 'studentId' | 'revision' | 'content'>[] = []
) => {
	const byStudent = new Map(comments.map(({ studentId, revision, content }) => [studentId, { revision, content }]));
	return {
		rubric: state.rubric,
		contextId: state.contextId,
		finalization: { revision: state.revision, finalizedAt: state.finalizedAt.toISOString() },
		students: rows.map(({ id, name, snapshot }): StudentGrading => ({
			id,
			name: snapshot?.name ?? name,
			comment: byStudent.get(id) ?? { revision: 0, content: '' },
			retiredScores: [],
			corrections: snapshot?.corrections.map((record) => ({ ...record, submissionUrl: null })) ?? [],
			...(snapshot ? { finalCalculation: snapshot.calculation } : {})
		}))
	};
};

export const requireOpenGrades = async (db: Reader, contextId: string) => {
	const [row] = await db
		.select({ finalizedAt: gradeFinalizations.finalizedAt })
		.from(gradeFinalizations)
		.where(eq(gradeFinalizations.contextId, contextId));
	if (row?.finalizedAt)
		error(409, 'Les résultats sont finalisés. Rouvrez la notation de cette classe avant de les modifier.');
};

export const readFrozenGrades = async (
	db: Reader,
	contextId: string,
	studentScope?: string | string[],
	includeComments = false
) => {
	const [state] = await db.select().from(gradeFinalizations).where(eq(gradeFinalizations.contextId, contextId));
	const frozen = requireFrozenGradeState(state);
	const rows =
		Array.isArray(studentScope) && !studentScope.length
			? []
			: await db
					.select({
						id: students.id,
						name: students.name,
						snapshot: finalizedStudentGrades
					})
					.from(teachingContexts)
					.innerJoin(students, eq(students.classId, teachingContexts.classId))
					.leftJoin(
						finalizedStudentGrades,
						and(
							eq(finalizedStudentGrades.contextId, teachingContexts.id),
							eq(finalizedStudentGrades.studentId, students.id)
						)
					)
					.where(
						and(
							eq(teachingContexts.id, contextId),
							typeof studentScope === 'string'
								? eq(students.id, studentScope)
								: studentScope
									? inArray(students.id, jsonIdSet(studentScope))
									: undefined
						)
					)
					.orderBy(asc(students.position), asc(Array.isArray(studentScope) ? students.id : students.name));
	if (typeof studentScope === 'string' && !rows.length) error(404, 'Étudiant indisponible dans cette classe.');
	const comments =
		includeComments && rows.length
			? await db
					.select({
						studentId: semesterComments.studentId,
						revision: semesterComments.revision,
						content: semesterComments.content
					})
					.from(semesterComments)
					.where(
						and(
							eq(semesterComments.contextId, contextId),
							inArray(semesterComments.studentId, jsonIdSet(rows.map((row) => row.id)))
						)
					)
			: [];
	return projectFrozenGrades(frozen, rows, comments);
};
