import { quizCloseReason, type QuizCloseDecision, type QuizTeacherProjection } from '../quiz-session.js';

// Fixtures in which the teacher deliberately confirms every absence and blank.
export const confirmQuizZeros = ({ revision, participants }: QuizTeacherProjection) => ({
	type: 'close' as const,
	requestId: crypto.randomUUID(),
	review: {
		revision,
		decisions: participants.flatMap<{ participantId: string; decision: QuizCloseDecision }>((row) => {
			const decision = quizCloseReason(row);
			return decision ? [{ participantId: row.id, decision }] : [];
		})
	}
});
