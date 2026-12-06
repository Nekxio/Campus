import type { RequestEvent } from '@sveltejs/kit';
import type { QuizRoomCleanup } from './cleanup.js';

export const quizRoomCleanupFor =
	(event: RequestEvent): QuizRoomCleanup =>
	async (runId) => {
		const { quizRoomStub } = await import('./http.js');
		await quizRoomStub(event, runId).purge();
	};
