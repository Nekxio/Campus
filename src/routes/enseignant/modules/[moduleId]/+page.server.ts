import type { Actions, PageServerLoad } from './$types';
import { moduleUpdateSchema } from '#lib/domain/teaching.js';
import { requireTeacherPage } from '#lib/server/auth/page-access.js';
import { withTeacherDatabase } from '#lib/server/teaching/database.js';
import { listClasses, getModule, getEditorAssociations, updateModule } from '#lib/server/teaching/service.js';
import { teachingId } from '#lib/server/teaching/http.js';
import { getEditorPublication } from '#lib/server/teaching/publications.js';
import { currentAcademicYear } from '#lib/domain/academic-year.js';
import { getManagedLessons } from '#lib/server/calendar/lesson-ownership.js';
import { teacherFormAction } from '#lib/server/teaching/form-actions.js';

export const actions = {
	saveModule: teacherFormAction(
		moduleUpdateSchema,
		(input, { locals, params }) =>
			withTeacherDatabase(locals, (db) => updateModule(db, teachingId(params.moduleId), input)),
		{ id: 'module-draft' }
	)
} satisfies Actions;
export const load: PageServerLoad = ({ locals, params, url, depends }) => {
	requireTeacherPage(locals);
	const id = teachingId(params.moduleId);
	const contextId = url.searchParams.has('contexte') ? teachingId(url.searchParams.get('contexte')!) : null;
	const classId = url.searchParams.has('classe') ? teachingId(url.searchParams.get('classe')!) : null;
	const academicYear = url.searchParams.get('annee') ?? (contextId || classId ? null : currentAcademicYear());
	depends('campus:editor-publication');
	return withTeacherDatabase(locals, async (db) => {
		const [classes, module, managedLessons, publication, associations] = await Promise.all([
			listClasses(db),
			getModule(db, id),
			getManagedLessons(db, id),
			getEditorPublication(db, id, { contextId, classId, academicYear }),
			getEditorAssociations(db, id)
		]);
		return { classes, module, managedLessons, publication, ...associations };
	});
};
