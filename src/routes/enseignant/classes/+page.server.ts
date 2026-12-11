import { readQuizEmailRequests, readQuizEmailStatuses } from '#lib/server/quiz-email/consent.js';
import type { Actions, PageServerLoad } from './$types';
import { privateFailureReason } from '#lib/server/auth/failure-reason.js';
import { requireTeacherPage } from '#lib/server/auth/page-access.js';
import { withTeacherDatabase } from '#lib/server/teaching/database.js';
import {
	addStudents,
	attachModule,
	changeStudent,
	createClass,
	getClassesData,
	resumeClassStudentErasure,
	updateClass
} from '#lib/server/teaching/service.js';
import { teachingId } from '#lib/server/teaching/http.js';
import { teacherFormAction } from '#lib/server/teaching/form-actions.js';
import { currentAcademicYear } from '#lib/domain/academic-year.js';
import { idSchema } from '#lib/domain/contracts.js';
import { z } from 'zod';
import { quizParticipantCleanupFor } from '#lib/server/quizzes/participant-cleanup-http.js';
import {
	attachModuleSchema,
	classInputSchema,
	classUpdateSchema,
	rosterInputSchema,
	studentDeleteSchema,
	studentUpdateSchema
} from '#lib/domain/teaching.js';
export const load: PageServerLoad = async ({ locals, url }) => {
	requireTeacherPage(locals);
	const selected = url.searchParams.get('classe');
	return withTeacherDatabase(locals, async (db) => {
		const data = await getClassesData(db, selected ? teachingId(selected) : undefined, currentAcademicYear());
		if (data.selected) {
			try {
				const statuses = await readQuizEmailStatuses(db, data.selected.id);
				data.selected.quizEmailRequests = await readQuizEmailRequests(db, data.selected.id);
				data.selected.quizEmailStatuses = Object.fromEntries(
					Object.entries(statuses).map(([id, { email, status, suppressed }]) => [id, { email, status, suppressed }])
				);
			} catch (cause) {
				if (privateFailureReason(cause) !== 'QUIZ_EMAIL_SCHEMA_MISSING') throw cause;
			}
		}
		return data;
	});
};

const studentIdentity = { classId: idSchema, studentId: idSchema };

export const actions = {
	createClass: teacherFormAction(classInputSchema, (input, { locals }) =>
		withTeacherDatabase(locals, (db) => createClass(db, { ...input, academicYear: currentAcademicYear() }))
	),
	updateClass: teacherFormAction(classUpdateSchema.extend({ classId: idSchema }), ({ classId, ...input }, { locals }) =>
		withTeacherDatabase(locals, (db) => updateClass(db, classId, input))
	),
	addStudent: teacherFormAction(
		rosterInputSchema.options[0].extend({ classId: idSchema }),
		({ classId, ...input }, { locals }) => withTeacherDatabase(locals, (db) => addStudents(db, classId, input))
	),
	importStudents: teacherFormAction(
		rosterInputSchema.options[1].extend({ classId: idSchema }),
		({ classId, ...input }, { locals }) => withTeacherDatabase(locals, (db) => addStudents(db, classId, input))
	),
	updateStudent: teacherFormAction(
		studentUpdateSchema.extend({
			...studentIdentity,
			emailRequestId: idSchema.optional()
		}),
		({ classId, studentId, ...input }, { locals }) =>
			withTeacherDatabase(locals, (db) => changeStudent(db, classId, studentId, input))
	),
	removeStudent: teacherFormAction(
		studentDeleteSchema.extend(studentIdentity),
		({ classId, studentId, ...input }, event) =>
			withTeacherDatabase(event.locals, (db) =>
				changeStudent(db, classId, studentId, input, quizParticipantCleanupFor(event))
			)
	),
	resumeStudentErasure: teacherFormAction(z.strictObject({ classId: idSchema }), ({ classId }, event) =>
		withTeacherDatabase(event.locals, (db) => resumeClassStudentErasure(db, classId, quizParticipantCleanupFor(event)))
	),
	attachModule: teacherFormAction(
		attachModuleSchema.extend({ classId: idSchema }),
		({ classId, ...input }, { locals }) => withTeacherDatabase(locals, (db) => attachModule(db, classId, input))
	)
} satisfies Actions;
