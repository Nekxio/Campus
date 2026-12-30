import type { PageServerLoad } from './$types';
import { teachingId } from '#lib/server/teaching/http.js';
import { withPublicDatabase } from '#lib/server/teaching/public-database.js';
import { getPublicClassPage } from '#lib/server/teaching/publications.js';
import { signupSchoolDomain, signupSecret } from '#lib/server/quiz-email/signup-config.js';

export const load: PageServerLoad = async ({ params, setHeaders, locals, url }) => {
	setHeaders({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' });
	const classId = teachingId(params.classId);
	const data = await withPublicDatabase(
		(db) => db.transaction((tx) => getPublicClassPage(tx, classId)),
		locals.serverTiming
	);
	return {
		...data,
		quizEmail: data.modules.length
			? {
					classId,
					enabled: Boolean(signupSecret(url.origin)),
					domain: signupSchoolDomain()
				}
			: null
	};
};
