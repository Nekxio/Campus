import { error, isHttpError, json, type RequestEvent } from '@sveltejs/kit';
import { dev } from '$app/env';
import { z } from 'zod';
import { quizGradeReceiptSchema, type QuizGradeWrite } from '../../domain/quiz-content.js';
import type { Database } from '../db/index.js';
import { requireTeacher } from '../auth/access.js';
import { withTeacherDatabase } from '../teaching/database.js';
import { readTeachingJson, teachingId } from '../teaching/http.js';
import { withPublicDatabase } from '../teaching/public-database.js';
import { requirePublicQuizRun } from '../teaching/quiz-public.js';
import { getPendingRoomErasureIds } from '../teaching/student-erasure.js';
import { quizAccessCodeSchema } from '../../domain/quiz-admission.js';
import { reportQuizRoomGrade } from '../teaching/quiz-rooms.js';
import { hashQuizCredential, issueQuizCredential, readQuizCredential } from './credentials.js';
import {
	QuizSessionError,
	type QuizDelegatedRoomGuard,
	type QuizRetakeCreate,
	type QuizLobbyRetirement,
	type QuizSessionActor,
	type QuizSessionCommand,
	type QuizSessionCreate
} from '../../domain/quiz-session.js';
import { quizRoomTransport } from './transport.js';

const headers = { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow' };
export const quizJson = (value: unknown, status = 200) => json(value, { status, headers });
export const requireQuizOrigin = (event: RequestEvent) => {
	if (
		event.request.headers.get('origin') !== event.url.origin ||
		event.request.headers.get('sec-fetch-site') === 'cross-site'
	)
		error(403, 'Origine de la requête refusée.');
};

export const quizEndpoint =
	(operation: (event: RequestEvent) => Promise<Response>) =>
	async (event: RequestEvent): Promise<Response> => {
		try {
			return await operation(event);
		} catch (cause) {
			if (isHttpError(cause)) return quizJson({ message: cause.body.message }, cause.status);
			if (cause instanceof QuizSessionError) return quizJson({ message: cause.message, code: cause.code }, 409);
			return quizJson({ message: 'Quiz indisponible. Conservez cet écran et réessayez.' }, 503);
		}
	};

export const quizTeacherRead = (operation: (db: Database, event: RequestEvent) => Promise<unknown>) =>
	quizEndpoint(async (event) => {
		requireTeacher(event.locals);
		return quizJson(await withTeacherDatabase(event.locals, (db) => operation(db, event)));
	});

export const quizTeacherWrite = <S extends z.ZodType>(
	schema: S,
	operation: (db: Database, event: RequestEvent, input: z.output<S>) => Promise<unknown>
) =>
	quizEndpoint(async (event) => {
		requireTeacher(event.locals);
		requireQuizOrigin(event);
		const checked = schema.safeParse(await readTeachingJson(event.request));
		if (!checked.success) error(422, 'Vérifiez les champs et références du quiz.');
		return quizJson(await withTeacherDatabase(event.locals, (db) => operation(db, event, checked.data)));
	});

export const quizRoomStub = (event: RequestEvent, runId: string) => {
	const { rpc, fetch } = quizRoomTransport(runId);
	return {
		initialize: (input: QuizSessionCreate) => rpc({ method: 'initialize', input }),
		teacherState: () => rpc({ method: 'teacherState' }),
		reportGrade: (input: QuizGradeWrite) => {
			const teacher = requireTeacher(event.locals);
			const identity = { teacherId: teacher.id, sessionId: event.locals.session!.id };
			if (dev)
				return withTeacherDatabase(event.locals, async (db) => {
					const { isQuizTeacherAuthorized } = await import('./teacher-authorization.js');
					if (!(await isQuizTeacherAuthorized(db, { ...identity, runId }))) error(403, 'Accès refusé.');
					return reportQuizRoomGrade(db, teacher.id, await rpc({ method: 'teacherState' }), input);
				});
			return rpc({ method: 'reportGrade', teacher: identity, input }).then((value) =>
				quizGradeReceiptSchema.parse(value)
			);
		},
		command: (
			actor: QuizSessionActor,
			command: QuizSessionCommand,
			delegated?: QuizDelegatedRoomGuard,
			uninitializedLobby?: QuizLobbyRetirement
		) => rpc({ method: 'command', actor, command, delegated, uninitializedLobby }),
		createRetake: (input: QuizRetakeCreate) => rpc({ method: 'createRetake', input }),
		admissionState: (actor: Extract<QuizSessionActor, { kind: 'participant' }>) =>
			rpc({ method: 'admissionState', actor }),
		admissionCodes: (exclude: string[]) => rpc({ method: 'admissionCodes', exclude }),
		accessCode: (participantId: string) => rpc({ method: 'accessCode', participantId }),
		resolveAccessCode: (code: string) => rpc({ method: 'resolveAccessCode', code }),
		claimAccessCode: (actor: Extract<QuizSessionActor, { kind: 'participant' }>, code: string) =>
			rpc({ method: 'claimAccessCode', actor, code }),
		participantState: (actor: Extract<QuizSessionActor, { kind: 'participant' }>) =>
			rpc({ method: 'participantState', actor }),
		purge: () => rpc({ method: 'purge' }),
		eraseParticipant: (participantId: string, retirement?: QuizLobbyRetirement) =>
			rpc({ method: 'eraseParticipant', participantId, retirement }),
		fetch
	};
};

const cookieName = 'coursely_quiz';
const roomCookiePath = (contextId: string, runId: string) => `/api/quizzes/${contextId}/rooms/${runId}`;

const admissionSchema = z.strictObject({ code: quizAccessCodeSchema, fullscreenConfirmed: z.boolean() });
const readAdmission = async (event: RequestEvent) => {
	requireQuizOrigin(event);
	const input = admissionSchema.safeParse(await readTeachingJson(event.request));
	if (!input.success) error(422, 'Saisissez le code individuel transmis par l’enseignant.');
	const contextId = teachingId(event.params.contextId);
	const runId = teachingId(event.params.runId);
	const blocked = await withPublicDatabase(async (db) => {
		const run = await requirePublicQuizRun(db, contextId, runId);
		return getPendingRoomErasureIds(db, run.contextId, runId);
	});
	const participantId = await quizRoomStub(event, runId).resolveAccessCode(input.data.code);
	if (new Set(blocked).has(participantId)) error(403, 'Code individuel invalide ou expiré.');
	const credential = event.cookies.get(cookieName);
	const parsed = readQuizCredential(credential);
	return { contextId, runId, participantId, credential, parsed, code: input.data.code };
};
const studentActor = async (runId: string, credential: string, participantId: string) => ({
	kind: 'participant' as const,
	participantId,
	credentialHash: await hashQuizCredential(runId, credential),
	connectionId: crypto.randomUUID()
});
const requireAdmission = async (
	stub: ReturnType<typeof quizRoomStub>,
	actor: Extract<QuizSessionActor, { kind: 'participant' }>
) => {
	const admission = await stub.admissionState(actor);
	if (!admission.available) error(409, 'Cet étudiant est déjà lié à un autre accès.');
	if (admission.participantId !== null && admission.participantId !== actor.participantId)
		error(409, 'Cet accès est déjà associé à un étudiant. Prévenez l’enseignant.');
	return admission;
};

export const prepareStudentQuiz = quizEndpoint(async (event) => {
	const { contextId, runId, participantId, credential: existing, parsed } = await readAdmission(event);
	const credential = parsed ? existing! : issueQuizCredential(participantId);
	await requireAdmission(quizRoomStub(event, runId), await studentActor(runId, credential, participantId));
	if (!parsed)
		event.cookies.set(cookieName, credential, {
			path: roomCookiePath(contextId, runId),
			httpOnly: true,
			secure: event.url.protocol === 'https:',
			sameSite: 'strict',
			maxAge: 8 * 3600
		});
	return quizJson({ prepared: true });
});

export const joinStudentQuiz = quizEndpoint(async (event) => {
	const { runId, participantId, credential, parsed, code } = await readAdmission(event);
	if (!parsed || !credential) error(428, 'Préparez votre accès depuis le formulaire, puis réessayez.');
	const actor = await studentActor(runId, credential, participantId);
	const stub = quizRoomStub(event, runId);
	await requireAdmission(stub, actor);
	return quizJson(await stub.claimAccessCode(actor, code));
});

export const readStudentQuizRoom = quizEndpoint(async (event) => {
	const upgrade = event.request.headers.get('upgrade')?.toLowerCase() === 'websocket';
	if (upgrade) requireQuizOrigin(event);
	const contextId = teachingId(event.params.contextId);
	const runId = teachingId(event.params.runId);
	const blocked = await withPublicDatabase(async (db) => {
		const run = await requirePublicQuizRun(db, contextId, runId);
		return getPendingRoomErasureIds(db, run.contextId, runId);
	});
	const excluded = new Set(blocked);
	const stub = quizRoomStub(event, runId);
	if (!upgrade) {
		const view = await stub.teacherState();
		const credential = event.cookies.get(cookieName);
		const parsed = readQuizCredential(credential);
		const admission =
			parsed && credential && !excluded.has(parsed.participantId)
				? await stub.admissionState(await studentActor(runId, credential, parsed.participantId))
				: null;
		return quizJson({
			id: view.id,
			title: view.title,
			status: view.status,
			joined: admission?.joined ?? false
		});
	}
	const credential = event.cookies.get(cookieName);
	const parsed = readQuizCredential(credential);
	if (!parsed || !credential) error(401, 'Rejoignez la salle avec votre code individuel.');
	const preparedActor = await studentActor(runId, credential, parsed.participantId);
	const admission = await stub.admissionState(preparedActor);
	if (!admission.participantId || excluded.has(admission.participantId))
		error(401, 'Rejoignez la salle avec votre code individuel.');
	const actor = { ...preparedActor, participantId: admission.participantId };
	const issuedAt = Date.now();
	// Reconnect only inside the room after the WebSocket request has been validated.
	// Reconstruct the entire internal request: client-supplied actor headers never cross this boundary.
	return stub.fetch(
		new Request('https://quiz-room.internal/socket', {
			headers: {
				Upgrade: 'websocket',
				'x-campus-quiz-actor': JSON.stringify(actor),
				'x-campus-quiz-issued-at': String(issuedAt),
				'x-campus-quiz-expires-at': String(issuedAt + 8 * 3600000)
			}
		})
	);
});
