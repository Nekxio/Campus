import { dev } from '$app/env';
import { quizGradeReceiptSchema } from '../../domain/quiz-content.js';
import type { QuizDelegatedRoomCommand, QuizSessionReceipt } from '../../domain/quiz-session.js';
import type { Database } from '../db/index.js';
import type { QuizRoomResolver } from '../teaching/quiz-rooms.js';
import { reportGrantQuizRoomGrade, type QuizRoomPrincipal } from './room-grant.js';
import { quizRoomTransport } from './transport.js';

export type DelegatedQuizRoomResolver = (id: string) => ReturnType<QuizRoomResolver> & {
	replayTeacherCommand: (command: QuizDelegatedRoomCommand, owner: string) => Promise<QuizSessionReceipt | null>;
};

export const createDelegatedQuizRoomResolver =
	(db: Database, principal: QuizRoomPrincipal): DelegatedQuizRoomResolver =>
	(runId) => {
		const { rpc } = quizRoomTransport(runId);
		return {
			initialize: (input) => rpc({ method: 'initialize', input }),
			teacherState: () => rpc({ method: 'teacherState' }),
			createRetake: (input) => rpc({ method: 'createRetake', input }),
			command: (actor, command, delegated) => rpc({ method: 'command', actor, command, delegated }),
			replayTeacherCommand: (command, owner) => rpc({ method: 'replayTeacherCommand', command, owner }),
			eraseParticipant: (participantId) => rpc({ method: 'eraseParticipant', participantId }),
			reportGrade: async (input) => {
				if (dev) {
					const view = await rpc({ method: 'teacherState' });
					return reportGrantQuizRoomGrade(db, principal, () => view, input);
				}
				return quizGradeReceiptSchema.parse(await rpc({ method: 'reportDelegatedGrade', principal, input }));
			}
		};
	};
