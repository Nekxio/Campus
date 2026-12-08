import { createDelegatedQuizRoomResolver } from '#lib/server/quizzes/delegated-room.js';
import { withAuth } from '#lib/server/auth/runtime.js';
import { handleRemoteMcp } from '#lib/server/mcp/http.js';
import type { RequestHandler } from './$types';
import { quizRoomCleanupFor } from '#lib/server/quizzes/cleanup-http.js';
import { quizParticipantCleanupFor } from '#lib/server/quizzes/participant-cleanup-http.js';
export const POST: RequestHandler = (event) =>
	withAuth((auth, client, origin) =>
		handleRemoteMcp(event.request, auth, client, origin, {
			purgeQuizRun: quizRoomCleanupFor(event),
			eraseQuizParticipant: quizParticipantCleanupFor(event),
			createRoomResolver: createDelegatedQuizRoomResolver
		})
	);
export const GET = POST;
export const DELETE = POST;
export const OPTIONS = POST;
