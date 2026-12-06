import { error } from '@sveltejs/kit';
import { requireTeacher } from '#lib/server/auth/access.js';
import { annualQuizCleanupSchema } from '#lib/domain/annual.js';
import { teachingEndpoint } from '#lib/server/teaching/http.js';
import { annualYear, resumeAnnualQuizCleanup } from '#lib/server/teaching/annual.js';
import { quizRoomCleanupFor } from '#lib/server/quizzes/cleanup-http.js';
import type { RequestHandler } from './$types';

const operation = teachingEndpoint(annualQuizCleanupSchema, (db, { academicYear }, event) => {
	if (annualYear(event.params.academicYear) !== academicYear)
		error(422, 'L’année confirmée ne correspond pas au dossier ouvert.');
	return resumeAnnualQuizCleanup(db, requireTeacher(event.locals).id, academicYear, {
		purgeQuizRun: quizRoomCleanupFor(event)
	});
});

export const POST: RequestHandler = async (event) => {
	const response = await operation(event);
	response.headers.set('cache-control', 'private, no-store');
	response.headers.set('x-robots-tag', 'noindex, nofollow');
	return response;
};
