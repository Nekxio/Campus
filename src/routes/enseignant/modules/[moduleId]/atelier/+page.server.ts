import type { PageServerLoad } from './$types';
import { requireTeacherPage } from '#lib/server/auth/page-access.js';
import { withTeacherDatabase } from '#lib/server/teaching/database.js';
import { getCourseWorkspace } from '#lib/server/teaching/course-workspace.js';
import { teachingId } from '#lib/server/teaching/http.js';

export const load: PageServerLoad = ({ locals, params, url }) => {
	requireTeacherPage(locals);
	const id = teachingId(params.moduleId);
	return withTeacherDatabase(locals, (db) =>
		getCourseWorkspace(db, id, url.searchParams.get('contexte'), url.searchParams.get('seance'))
	);
};
