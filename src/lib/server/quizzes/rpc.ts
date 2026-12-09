import { z } from 'zod';
import { idSchema } from '../../domain/contracts.js';
import { quizAccessCodeSchema } from '../../domain/quiz-admission.js';
import { quizGradeWriteSchema, type QuizGradeReceipt } from '../../domain/quiz-content.js';
import {
	quizDelegatedRoomCommandSchema,
	quizDelegatedRoomGuardSchema,
	quizRetakeCreateSchema,
	quizLobbyRetirementSchema,
	quizParticipantActorSchema,
	quizSessionActorSchema,
	quizSessionCommandSchema,
	quizSessionCreateSchema,
	quizSessionErrorCodeSchema,
	type QuizParticipantProjection,
	type QuizSessionReceipt,
	type QuizSessionReview,
	type QuizTeacherProjection
} from '../../domain/quiz-session.js';

export const quizTeacherIdentitySchema = z.strictObject({
	teacherId: z.string().min(1).max(256),
	sessionId: z.string().min(1).max(256)
});
export const quizTeacherAuthorizationSchema = quizTeacherIdentitySchema.extend({ runId: idSchema });
export const quizGradeTransferSchema = z.strictObject({
	teacher: quizTeacherIdentitySchema,
	input: quizGradeWriteSchema
});
const authorityId = z.string().min(1).max(256);
export const quizRoomPrincipalSchema = z.strictObject({
	teacherId: authorityId,
	clientId: authorityId,
	scopes: z.array(z.string().min(1).max(100)).max(100),
	grant: z.strictObject({
		consentId: authorityId,
		reference: authorityId.nullable(),
		sessionId: authorityId.nullable(),
		expiresAt: z.int().positive()
	})
});
export const quizDelegatedGradeTransferSchema = z.strictObject({
	principal: quizRoomPrincipalSchema,
	input: quizGradeWriteSchema
});
export const quizDelegatedRoomReplaySchema = z.strictObject({
	command: quizDelegatedRoomCommandSchema,
	owner: quizDelegatedRoomGuardSchema.shape.owner
});

export const quizRoomRpcInputSchema = z.discriminatedUnion('method', [
	z.strictObject({ method: z.literal('initialize'), input: quizSessionCreateSchema }),
	z.strictObject({ method: z.literal('teacherState') }),
	z.strictObject({ method: z.literal('accessCode'), participantId: idSchema }),
	z.strictObject({ method: z.literal('admissionCodes'), exclude: z.array(idSchema) }),
	z.strictObject({ method: z.literal('resolveAccessCode'), code: quizAccessCodeSchema }),
	z.strictObject({
		method: z.literal('claimAccessCode'),
		code: quizAccessCodeSchema,
		actor: quizParticipantActorSchema
	}),
	quizGradeTransferSchema.extend({ method: z.literal('reportGrade') }),
	quizDelegatedGradeTransferSchema.extend({ method: z.literal('reportDelegatedGrade') }),
	quizDelegatedRoomReplaySchema.extend({ method: z.literal('replayTeacherCommand') }),
	z.strictObject({
		method: z.literal('command'),
		actor: quizSessionActorSchema,
		command: quizSessionCommandSchema,
		delegated: quizDelegatedRoomGuardSchema.optional(),
		uninitializedLobby: quizLobbyRetirementSchema.optional()
	}),
	z.strictObject({ method: z.literal('createRetake'), input: quizRetakeCreateSchema }),
	z.strictObject({
		method: z.literal('participantState'),
		actor: quizParticipantActorSchema
	}),
	z.strictObject({ method: z.literal('admissionState'), actor: quizParticipantActorSchema }),
	z.strictObject({
		method: z.literal('eraseParticipant'),
		participantId: idSchema,
		retirement: quizLobbyRetirementSchema.optional()
	}),
	z.strictObject({ method: z.literal('purge') })
]);
export type QuizRoomRpcInput = z.infer<typeof quizRoomRpcInputSchema>;

export const quizRoomErrorCodeSchema = z.enum([
	'quiz_room_not_initialized',
	'quiz_room_purged',
	'quiz_room_identity_conflict',
	'quiz_room_storage_incomplete'
]);
export const quizRoomRpcErrorSchema = z.discriminatedUnion('kind', [
	z.strictObject({
		kind: z.literal('http'),
		status: z.union([
			z.literal(400),
			z.literal(401),
			z.literal(403),
			z.literal(404),
			z.literal(409),
			z.literal(422),
			z.literal(503)
		]),
		message: z.string().max(1000)
	}),
	z.strictObject({
		kind: z.literal('domain'),
		code: quizSessionErrorCodeSchema,
		message: z.string().max(1000)
	}),
	z.strictObject({
		kind: z.literal('room'),
		code: quizRoomErrorCodeSchema,
		message: z.string().max(1000)
	}),
	z.strictObject({
		kind: z.literal('invalid_input'),
		code: z.literal('invalid_input'),
		message: z.string().max(1000)
	})
]);
export type QuizRoomRpcError = z.infer<typeof quizRoomRpcErrorSchema>;

export type QuizRoomRpcValues = {
	initialize: QuizTeacherProjection;
	teacherState: QuizTeacherProjection;
	accessCode: string;
	admissionCodes: { id: string; code: string }[];
	resolveAccessCode: string;
	claimAccessCode: { joined: true };
	reportGrade: QuizGradeReceipt;
	reportDelegatedGrade: QuizGradeReceipt;
	replayTeacherCommand: QuizSessionReceipt | null;
	command: {
		receipt: QuizSessionReceipt;
		view: QuizTeacherProjection | QuizParticipantProjection;
		review?: QuizSessionReview;
	};
	createRetake: QuizTeacherProjection;
	participantState: QuizParticipantProjection;
	admissionState: { joined: boolean; participantId: string | null; available: boolean };
	eraseParticipant: { retired: boolean } | null;
	purge: null;
};
export type QuizRoomRpcSuccess = {
	[Method in keyof QuizRoomRpcValues]: {
		ok: true;
		method: Method;
		value: QuizRoomRpcValues[Method];
	};
}[keyof QuizRoomRpcValues];
export type QuizRoomRpcResult = QuizRoomRpcSuccess | { ok: false; error: QuizRoomRpcError };
