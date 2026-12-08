import { error } from '@sveltejs/kit';
import { z } from 'zod';
import { requireTeacher } from '#lib/server/auth/access.js';
import { quizRoomStub, quizTeacherWrite } from '#lib/server/quizzes/http.js';
import { requireQuizRun } from '#lib/server/teaching/quiz-rooms.js';
import { getPendingRoomErasureIds, wasStudentErased } from '#lib/server/teaching/student-erasure.js';

const admissionRequest = z.union([
	z.strictObject({ participantId: z.uuid() }),
	z.strictObject({ purpose: z.literal('distribution') })
]);

export const POST = quizTeacherWrite(admissionRequest, async (db, event, input) => {
	const run = await requireQuizRun(db, event.params.runId!, requireTeacher(event.locals).id);
	if (run.status === 'closed') error(404, 'Admission indisponible.');
	if ('purpose' in input) {
		const excluded = await getPendingRoomErasureIds(db, run.contextId, run.id);
		return { codes: await quizRoomStub(event, run.id).admissionCodes(excluded) };
	}
	if (await wasStudentErased(db, run.contextId, input.participantId)) error(404, 'Admission indisponible.');
	return { code: await quizRoomStub(event, run.id).accessCode(input.participantId) };
});
