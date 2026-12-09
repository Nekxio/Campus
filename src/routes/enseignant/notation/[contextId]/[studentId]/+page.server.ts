import type { Actions, PageServerLoad } from './$types';
import { z } from 'zod';
import { idSchema } from '#lib/domain/contracts.js';
import { correctionWriteSchema, semesterCommentWriteSchema } from '#lib/domain/grading.js';
import { correctionAssessmentParameter } from '#lib/domain/grading-selection.js';
import { requireTeacherPage } from '#lib/server/auth/page-access.js';
import { withTeacherDatabase } from '#lib/server/teaching/database.js';
import { getDetailedCorrection, saveCorrection, saveSemesterComment } from '#lib/server/teaching/grading.js';
import { teachingId } from '#lib/server/teaching/http.js';
import { teacherFormAction } from '#lib/server/teaching/form-actions.js';

export const actions = {
	saveAssessment: teacherFormAction(
		z.strictObject({ assessmentId: idSchema, correction: correctionWriteSchema, requestId: z.uuid().optional() }),
		(input, { locals, params }) =>
			withTeacherDatabase(locals, (db) =>
				saveCorrection(
					db,
					teachingId(params.contextId),
					teachingId(params.studentId),
					input.assessmentId,
					input.correction,
					true,
					input.requestId
				)
			),
		{ id: 'assessment-correction' }
	),
	saveComment: teacherFormAction(
		semesterCommentWriteSchema.extend({ requestId: z.uuid().optional() }),
		({ requestId, ...input }, { locals, params }) =>
			withTeacherDatabase(locals, (db) =>
				saveSemesterComment(db, teachingId(params.contextId), teachingId(params.studentId), input, true, requestId)
			),
		{ id: 'semester-comment' }
	)
} satisfies Actions;
export const load: PageServerLoad = async ({ locals, params, url }) => {
	requireTeacherPage(locals);
	const requested = idSchema.safeParse(url.searchParams.get(correctionAssessmentParameter));
	const file = url.searchParams.get('file');
	const queueMode: 'blocages' | 'evaluations' | 'etudiants' =
		file === 'blocages' || file === 'evaluations' ? file : 'etudiants';
	const data = await withTeacherDatabase(locals, (db) =>
		getDetailedCorrection(db, teachingId(params.contextId), teachingId(params.studentId), queueMode === 'blocages')
	);
	return { ...data, requestedAssessmentId: requested.data ?? null, queueMode };
};
