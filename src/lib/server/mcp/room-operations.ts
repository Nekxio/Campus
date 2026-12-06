import { z } from 'zod';
import { error } from '@sveltejs/kit';
import { idSchema } from '../../domain/contracts.js';
import { importFingerprint } from '../../domain/module-import.js';
import {
	quizDelegatedRoomCommandSchema,
	quizRoomCommandRequiresGrades,
	quizRoomCommandRequiresReview,
	quizRoomOpenSchema
} from '../../domain/quiz-session.js';
import type { Database } from '../db/index.js';
import {
	commandQuizRoom,
	completeQuizRoomCommand,
	getQuizRoomCandidates,
	getQuizRoomMetadata,
	openQuizRoom,
	requireQuizRun
} from '../teaching/quiz-rooms.js';
import { reconcileRoomErasures } from '../teaching/student-erasure.js';
import type { DelegatedQuizRoomResolver } from '../quizzes/delegated-room.js';
import {
	quizRoomControlScopes,
	quizRoomGradeScopes,
	quizRoomReadScopes,
	requireQuizRoomGrant,
	type QuizRoomPrincipal
} from '../quizzes/room-grant.js';
import { reviewQuizRoomCommand } from './room-impact.js';

export { quizRoomOpenSchema, quizRoomCommandRequiresGrades };
export type { QuizRoomPrincipal };

export const quizRoomTargetInput = z.strictObject({ runId: idSchema });
export const quizRoomCommandInput = quizRoomTargetInput.extend({ command: quizDelegatedRoomCommandSchema });
type RoomTarget = z.output<typeof quizRoomTargetInput>;
type RoomCommand = z.output<typeof quizRoomCommandInput>;

type RoomReview = {
	revision: number;
	impact: Awaited<ReturnType<typeof reviewQuizRoomCommand>>;
};

export const quizRoomOperations = (
	db: Database,
	principal: QuizRoomPrincipal,
	roomFor: DelegatedQuizRoomResolver = () => error(503, 'Le service de quiz en direct est indisponible.')
) => {
	const readRoom = async (runId: string) => {
		const run = await requireQuizRun(db, runId, principal.teacherId);
		const room = roomFor(run.id);
		await reconcileRoomErasures(db, run, room.eraseParticipant);
		return { run, room };
	};
	const authorizeCommand = (command: RoomCommand['command']) =>
		requireQuizRoomGrant(
			db,
			principal,
			quizRoomCommandRequiresGrades(command.type) ? quizRoomGradeScopes : quizRoomControlScopes
		);
	// Access-token rotation preserves retries. A new consent from the same client gets a different owner.
	const owner = (confirmationKey?: string) =>
		importFingerprint({
			kind: 'quiz-room-oauth',
			teacherId: principal.teacherId,
			clientId: principal.clientId,
			consentId: principal.grant.consentId,
			reference: principal.grant.reference,
			...(confirmationKey ? { confirmationKey } : {})
		});
	return {
		getRoom: async ({ runId }: RoomTarget) => {
			await requireQuizRoomGrant(db, principal, quizRoomReadScopes);
			const { run, room } = await readRoom(runId);
			return { ...(await getQuizRoomMetadata(db, run)), view: await room.teacherState() };
		},
		getCandidates: async ({ runId }: RoomTarget) => {
			await requireQuizRoomGrant(db, principal, quizRoomReadScopes);
			return { candidates: await getQuizRoomCandidates(db, runId, principal.teacherId) };
		},
		openRoom: async (input: z.output<typeof quizRoomOpenSchema>) => {
			await requireQuizRoomGrant(db, principal, quizRoomControlScopes);
			return openQuizRoom(db, roomFor, principal.teacherId, input);
		},
		replayCommand: async ({ runId, command }: RoomCommand, confirmationKey?: string) => {
			await authorizeCommand(command);
			const { run, room } = await readRoom(runId);
			const receipt = await room.replayTeacherCommand(command, await owner(confirmationKey));
			if (!receipt) return null;
			return completeQuizRoomCommand(db, roomFor, run, receipt, command.type === 'close');
		},
		reviewCommand: async ({ runId, command }: RoomCommand): Promise<RoomReview | undefined> => {
			await authorizeCommand(command);
			if (!quizRoomCommandRequiresReview(command.type)) return undefined;
			const { room } = await readRoom(runId);
			const view = await room.teacherState();
			return { revision: view.revision, impact: await reviewQuizRoomCommand(view, command) };
		},
		commandRoom: async (
			{ runId, command }: RoomCommand,
			review?: RoomReview,
			executeBefore?: number,
			confirmationKey?: string
		) => {
			await authorizeCommand(command);
			if (quizRoomCommandRequiresReview(command.type) && (!review || (review.impact && executeBefore === undefined)))
				error(409, 'Relisez les effets de cette commande avant de la confirmer.');
			return commandQuizRoom(db, roomFor, principal.teacherId, runId, command, {
				owner: await owner(confirmationKey),
				expectedRevision: review?.revision,
				executeBefore: Math.min(executeBefore ?? principal.grant.expiresAt, principal.grant.expiresAt)
			});
		}
	};
};
