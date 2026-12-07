import { annualActionSchema, annualQuizCleanupSchema } from '#lib/domain/annual.js';
import { requireTeacher } from '#lib/server/auth/access.js';
import { teacherFormAction } from '#lib/server/teaching/form-actions.js';
import type { Actions, PageServerLoad } from './$types';
import { requireTeacherPage } from '#lib/server/auth/page-access.js';
import { withTeacherDatabase } from '#lib/server/teaching/database.js';
import { annualYear, decideAnnualYear, getAnnualData, resumeAnnualQuizCleanup } from '#lib/server/teaching/annual.js';

import { quizRoomCleanupFor } from '#lib/server/quizzes/cleanup-http.js';

export const load: PageServerLoad = async (event) => {
	const { locals, url, setHeaders } = event;
	const teacher = requireTeacherPage(locals);
	setHeaders({ 'cache-control': 'private, no-store' });
	const selected = url.searchParams.get('annee');
	return withTeacherDatabase(locals, (db) =>
		getAnnualData(db, teacher.id, selected ? annualYear(selected) : undefined)
	);
};

export const actions = {
	decideYear: teacherFormAction(annualActionSchema, (input, event) =>
		withTeacherDatabase(event.locals, (db) =>
			decideAnnualYear(db, requireTeacher(event.locals).id, input, { purgeQuizRun: quizRoomCleanupFor(event) })
		)
	),
	resumeQuizCleanup: teacherFormAction(annualQuizCleanupSchema, ({ academicYear }, event) =>
		withTeacherDatabase(event.locals, (db) =>
			resumeAnnualQuizCleanup(db, requireTeacher(event.locals).id, academicYear, {
				purgeQuizRun: quizRoomCleanupFor(event)
			})
		)
	)
} satisfies Actions;
