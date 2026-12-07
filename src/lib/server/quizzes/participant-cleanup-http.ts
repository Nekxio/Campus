import type { RequestEvent } from '@sveltejs/kit';
import type { QuizParticipantCleanup } from '../teaching/student-erasure.js';

export const quizParticipantCleanupFor =
	(event: RequestEvent): QuizParticipantCleanup =>
	async (runId, participantId, retirement) => {
		const { quizRoomStub } = await import('./http.js');
		return (await quizRoomStub(event, runId).eraseParticipant(participantId, retirement))?.retired;
	};
