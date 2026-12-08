import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { idSchema } from '#lib/domain/contracts.js';
import { requireTeacher } from '#lib/server/auth/access.js';
import { withTeacherDatabase } from '#lib/server/teaching/database.js';
import { readTeachingJson } from '#lib/server/teaching/http.js';
import { searchTeacherWorkspace } from '#lib/server/teaching/workspace-search.js';

const querySchema = z.strictObject({ query: z.string().trim().min(2).max(100), moduleId: idSchema.optional() });

export const POST: RequestHandler = async ({ locals, request, url, setHeaders }) => {
	setHeaders({ 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow' });
	requireTeacher(locals);
	if (request.headers.get('origin') !== url.origin) error(403, 'Origine de la recherche refusée.');
	const input = querySchema.safeParse(await readTeachingJson(request));
	if (!input.success) error(422, 'Saisissez entre 2 et 100 caractères.');
	const matches = await withTeacherDatabase(locals, (db) =>
		searchTeacherWorkspace(db, input.data.query, { moduleId: input.data.moduleId })
	);
	return json({ matches });
};
