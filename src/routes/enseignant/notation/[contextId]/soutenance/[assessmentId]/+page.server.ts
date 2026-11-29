import type { Actions, PageServerLoad } from './$types';
import { oralGradeCommandSchema, oralRefreshSchema, oralScheduleCommandSchema } from '#lib/domain/oral-defense.js';
import { requireTeacherPage } from '#lib/server/auth/page-access.js';
import { requireTeacher } from '#lib/server/auth/access.js';
import { withTeacherDatabase } from '#lib/server/teaching/database.js';
import { teacherFormAction } from '#lib/server/teaching/form-actions.js';
import { teachingId } from '#lib/server/teaching/http.js';
import { getOralWorkspace, saveOralPassage, saveOralSchedule } from '#lib/server/teaching/oral-defense.js';

export const load: PageServerLoad = async ({ locals, params, url }) => {
	requireTeacherPage(locals);
	const workspace = await withTeacherDatabase(locals, (db) =>
		getOralWorkspace(
			db,
			teachingId(params.contextId),
			teachingId(params.assessmentId),
			url.searchParams.getAll('etudiant')
		)
	);
	return { workspace };
};

export const actions = {
	refreshPassage: teacherFormAction(
		oralRefreshSchema,
		(input, { locals, params }) =>
			withTeacherDatabase(locals, (db) =>
				getOralWorkspace(db, teachingId(params.contextId), teachingId(params.assessmentId), input.studentIds)
			),
		{ id: 'oral-refresh' }
	),
	savePassage: teacherFormAction(
		oralGradeCommandSchema,
		(input, { locals, params }) =>
			withTeacherDatabase(locals, (db) =>
				saveOralPassage(
					db,
					requireTeacher(locals).id,
					teachingId(params.contextId),
					teachingId(params.assessmentId),
					input
				)
			),
		{ id: 'oral-passage' }
	),
	saveSchedule: teacherFormAction(
		oralScheduleCommandSchema,
		(input, { locals, params }) =>
			withTeacherDatabase(locals, (db) =>
				saveOralSchedule(
					db,
					requireTeacher(locals).id,
					teachingId(params.contextId),
					teachingId(params.assessmentId),
					input
				)
			),
		{ id: 'oral-schedule' }
	)
} satisfies Actions;
