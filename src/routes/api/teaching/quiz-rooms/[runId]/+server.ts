import { quizTeacherRoomCommandSchema } from '#lib/domain/quiz-session.js';
import { requireTeacher } from '#lib/server/auth/access.js';
import { withTeacherDatabase } from '#lib/server/teaching/database.js';
import { commandQuizRoom, getQuizRoomMetadata, requireQuizRun } from '#lib/server/teaching/quiz-rooms.js';
import { reconcileRoomErasures } from '#lib/server/teaching/student-erasure.js';
import { quizEndpoint, quizJson, quizRoomStub, quizTeacherWrite, requireQuizOrigin } from '#lib/server/quizzes/http.js';

export const GET = quizEndpoint(async (event) => {
	const teacher = requireTeacher(event.locals);
	const upgrade = event.request.headers.get('upgrade')?.toLowerCase() === 'websocket';
	if (upgrade) requireQuizOrigin(event);
	const data = await withTeacherDatabase(event.locals, async (db) => {
		const run = await requireQuizRun(db, event.params.runId!, teacher.id);
		await reconcileRoomErasures(db, run, quizRoomStub(event, run.id).eraseParticipant);
		return getQuizRoomMetadata(db, run);
	});
	const stub = quizRoomStub(event, data.run.id);
	if (upgrade)
		return stub.fetch(
			new Request('https://quiz-room.internal/socket', {
				headers: {
					Upgrade: 'websocket',
					'x-campus-quiz-actor': '{"kind":"teacher"}',
					'x-campus-quiz-teacher': JSON.stringify({
						teacherId: teacher.id,
						sessionId: event.locals.session!.id
					}),
					'x-campus-quiz-issued-at': String(Date.now()),
					'x-campus-quiz-expires-at': String(event.locals.session!.expiresAt.getTime())
				}
			})
		);
	return quizJson({ ...data, view: await stub.teacherState() });
});

export const POST = quizTeacherWrite(quizTeacherRoomCommandSchema, (db, event, input) =>
	commandQuizRoom(db, (id) => quizRoomStub(event, id), requireTeacher(event.locals).id, event.params.runId!, input)
);
