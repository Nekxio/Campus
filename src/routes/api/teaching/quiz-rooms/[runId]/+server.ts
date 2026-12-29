import {
	createEmptyQuizLobby,
	projectQuizSessionForTeacher,
	quizTeacherRoomCommandSchema
} from '#lib/domain/quiz-session.js';
import { requireTeacher } from '#lib/server/auth/access.js';
import { withTeacherDatabase } from '#lib/server/teaching/database.js';
import {
	commandQuizRoom,
	getQuizLobbyRecovery,
	getQuizRoomMetadata,
	isUninitializedQuizRoom,
	requireQuizRun
} from '#lib/server/teaching/quiz-rooms.js';
import { reconcileRoomErasures } from '#lib/server/teaching/student-erasure.js';
import { quizEndpoint, quizJson, quizRoomStub, quizTeacherWrite, requireQuizOrigin } from '#lib/server/quizzes/http.js';

export const GET = quizEndpoint(async (event) => {
	const teacher = requireTeacher(event.locals);
	const upgrade = event.request.headers.get('upgrade')?.toLowerCase() === 'websocket';
	if (upgrade) requireQuizOrigin(event);
	return withTeacherDatabase(event.locals, async (db) => {
		const run = await requireQuizRun(db, event.params.runId!, teacher.id);
		const stub = quizRoomStub(event, run.id);
		await reconcileRoomErasures(db, run, stub.eraseParticipant);
		const data = await getQuizRoomMetadata(db, run);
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
		try {
			const view = await stub.teacherState();
			return quizJson({
				...data,
				view,
				...(run.status !== 'closed' && view.status === 'closed'
					? view.startedAt === null
						? { abandonmentPending: true }
						: { transferPending: true }
					: {})
			});
		} catch (cause) {
			if (!isUninitializedQuizRoom(cause)) throw cause;
			const lobby = await getQuizLobbyRecovery(db, run);
			if (!lobby) throw cause;
			return quizJson({
				...data,
				view: projectQuizSessionForTeacher(createEmptyQuizLobby(lobby), Date.now()),
				initializationPending: true
			});
		}
	});
});

export const POST = quizTeacherWrite(quizTeacherRoomCommandSchema, (db, event, input) =>
	commandQuizRoom(db, (id) => quizRoomStub(event, id), requireTeacher(event.locals).id, event.params.runId!, input)
);
