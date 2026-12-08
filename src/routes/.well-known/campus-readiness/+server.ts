import { CAMPUS_RELEASE_SHA, ORIGIN } from '$app/env/private';
import { releaseShaHeader } from '#lib/deployment-readiness.js';
import { modulePublications } from '#lib/server/db/schema.js';
import { withPublicDatabase } from '#lib/server/teaching/public-database.js';
import type { RequestHandler } from './$types';

const readinessResponse = (status: 204 | 404 | 503) => {
	const headers = new Headers({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' });
	if (status === 204) headers.set(releaseShaHeader, CAMPUS_RELEASE_SHA);
	return new Response(null, { status, headers });
};

export const GET: RequestHandler = async ({ url, request }) => {
	if (
		url.origin !== ORIGIN ||
		!url.origin.startsWith('https://') ||
		!/^[a-f0-9]{40}$/.test(CAMPUS_RELEASE_SHA) ||
		request.headers.get(releaseShaHeader) !== CAMPUS_RELEASE_SHA
	)
		return readinessResponse(404);
	try {
		// Resolve the publication schema through the public database binding without accessing any row.
		await withPublicDatabase((db) =>
			db.select({ snapshot: modulePublications.snapshot }).from(modulePublications).limit(0)
		);
		return readinessResponse(204);
	} catch {
		return readinessResponse(503);
	}
};
