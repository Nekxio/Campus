import type { PageServerLoad } from './$types';
import { teachingId } from '#lib/server/teaching/http.js';
import { withPublicDatabase } from '#lib/server/teaching/public-database.js';
import { getPublicModulePage } from '#lib/server/teaching/publications.js';

export const load: PageServerLoad = async ({ params, setHeaders, locals }) => {
	setHeaders({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' });
	const contextId = teachingId(params.contextId);
	const { published, classId } = await withPublicDatabase(
		(db) => getPublicModulePage(db, contextId),
		locals.serverTiming
	);
	locals.publicClassId = classId;
	return published;
};
