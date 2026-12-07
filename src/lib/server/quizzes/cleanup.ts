export type QuizRoomCleanup = (runId: string) => Promise<void>;

const roomsPerRequest = 8;

export const advanceQuizRoomCleanup = async (
	pending: readonly string[],
	cleanup: QuizRoomCleanup,
	acknowledge: (runId: string) => Promise<readonly string[]>
): Promise<number> => {
	let remaining = pending;
	for (let attempted = 0; attempted < roomsPerRequest && remaining.length; attempted++) {
		const runId = remaining[0];
		await cleanup(runId);
		// A failed acknowledgement leaves this room retryable. Its room operation must be idempotent.
		remaining = await acknowledge(runId);
	}
	return remaining.length;
};
