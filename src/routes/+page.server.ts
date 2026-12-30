import type { PageServerLoad } from './$types';
import { requireTeacherPage } from '#lib/server/auth/page-access.js';
import { withTeacherDatabase } from '#lib/server/teaching/database.js';
import { getTeacherHome } from '#lib/server/teaching/home.js';
import { validTeachingMonth } from '#lib/teaching/calendar.js';
export const load: PageServerLoad = async ({ locals, url }) => {
	const user = requireTeacherPage(locals);
	const month = validTeachingMonth(url.searchParams.get('mois'));
	return {
		user: { name: user.name },
		calendarSession: JSON.stringify([user.id, locals.session!.createdAt.getTime()]),
		...(await withTeacherDatabase(locals, (db) => getTeacherHome(db, user.id, new Date(), month)))
	};
};
