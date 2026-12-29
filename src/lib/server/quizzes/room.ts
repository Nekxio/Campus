import { DurableObject } from 'cloudflare:workers';
import { error, isHttpError } from '@sveltejs/kit';
import {
	applyQuizSessionCommand,
	createEmptyQuizLobby,
	createQuizRetakeSession,
	createQuizSession,
	eraseQuizParticipant,
	expireQuizSession,
	getQuizSessionDeadline,
	retireEmptyQuizLobby,
	projectQuizSessionForParticipant,
	projectQuizSessionForTeacher,
	quizDelegatedRoomCommandSchema,
	quizDelegatedRoomGuardSchema,
	quizLobbyRetirementSchema,
	quizSessionActorSchema,
	quizSessionCommandSchema,
	QuizSessionError,
	replayDelegatedQuizRoomCommand,
	type QuizDelegatedRoomGuard,
	type QuizRetakeCreate,
	type QuizLobbyRetirement,
	type QuizSessionActor,
	type QuizSessionCommand,
	type QuizSessionState,
	type QuizTeacherProjection
} from '#lib/domain/quiz-session.js';
import { idSchema } from '#lib/domain/contracts.js';
import { importFingerprint } from '#lib/domain/module-import.js';
import {
	quizRoomErrorCodeSchema,
	quizRoomRpcErrorSchema,
	quizRoomRpcInputSchema,
	quizDelegatedGradeTransferSchema,
	quizDelegatedRoomReplaySchema,
	quizGradeTransferSchema,
	type QuizRoomRpcResult
} from './rpc.js';
import { z } from 'zod';
import { quizTeacherIdentitySchema } from './rpc.js';
import type { QuizAuthorization } from './authorization-worker.js';
import { createDatabase, createTursoClient, type Database } from '../db/index.js';
import { isQuizTeacherAuthorized } from './teacher-authorization.js';
import { reportQuizRoomGrade } from '../teaching/quiz-rooms.js';
import { privateFailureReason } from '../auth/failure-reason.js';
import { readQuizConnectionExpiry } from './connection-lease.js';
import { reportGrantQuizRoomGrade } from './room-grant.js';
import { createQuizAccessCode } from '../../domain/quiz-admission.js';

type QuizRoomInput = Parameters<typeof createQuizSession>[0];
type ParticipantActor = Extract<QuizSessionActor, { kind: 'participant' }>;
const quizRoomConnectionSchema = z
	.strictObject({
		actor: quizSessionActorSchema,
		expiresAt: z.int().nonnegative(),
		teacher: quizTeacherIdentitySchema.optional()
	})
	.refine((connection) => (connection.actor.kind === 'teacher') === Boolean(connection.teacher));
type QuizRoomConnection = z.infer<typeof quizRoomConnectionSchema>;
type QuizRoomRecord = {
	storageVersion: 1;
	state: Omit<QuizSessionState, 'content' | 'participants' | 'excludedParticipants'>;
	participantIds: string[];
	excludedParticipantIds: string[];
};

const stateKey = 'quiz-session';
const contentKey = 'quiz-content';
const participantKeyPrefix = 'quiz-participant:';
const initializationKey = 'quiz-initialization';
const purgedKey = 'quiz-purged';
const erasedKeyPrefix = 'quiz-erased:';
const erasedKeyFor = async (id: string) => erasedKeyPrefix + (await importFingerprint({ participant: id }));
const maxMessageBytes = 256 * 1024;
const participantSocketCommands = new Set<QuizSessionCommand['type']>([
	'save_answers',
	'submit',
	'report_incident',
	'consume_review'
]);
const projectForActor = (state: QuizSessionState, actor: QuizSessionActor, now: number) =>
	actor.kind === 'teacher'
		? projectQuizSessionForTeacher(state, now)
		: projectQuizSessionForParticipant(state, actor, now);

const initializationSnapshot = (state: QuizSessionState) =>
	JSON.stringify({
		id: state.id,
		sourceSessionId: state.sourceSessionId,
		createdAt: state.createdAt,
		content: state.content,
		roster: state.participants.map(({ id, name, questionOrder, optionOrder }) => ({
			id,
			name,
			questionOrder,
			optionOrder
		}))
	});

const connectionFromRequest = (request: Request, now: number): QuizRoomConnection | null => {
	try {
		const rawActor = request.headers.get('x-campus-quiz-actor');
		if (!rawActor || rawActor.length > 1024) return null;
		const rawTeacher = request.headers.get('x-campus-quiz-teacher');
		if (rawTeacher && rawTeacher.length > 1024) return null;
		const expiresAt = readQuizConnectionExpiry(request.headers, now);
		if (expiresAt === null) return null;
		const connection = quizRoomConnectionSchema.safeParse({
			actor: JSON.parse(rawActor),
			expiresAt,
			...(rawTeacher ? { teacher: JSON.parse(rawTeacher) } : {})
		});
		return connection.success ? connection.data : null;
	} catch {
		return null;
	}
};

export class QuizRoom extends DurableObject<Cloudflare.Env> {
	// Wrangler cannot infer loopback exports before SvelteKit builds the worker entry point.
	declare protected ctx: DurableObject<Cloudflare.Env>['ctx'] & {
		readonly exports: { QuizAuthorization: Service<QuizAuthorization> };
	};
	protected observeRoomStorage?: (operation: 'read' | 'serialize', key: string, bytes: number) => void;
	#storedState: QuizSessionState | undefined;

	constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
		super(ctx, env);
		ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
	}

	async rpc(value: unknown): Promise<QuizRoomRpcResult> {
		const checked = quizRoomRpcInputSchema.safeParse(value);
		if (!checked.success)
			return {
				ok: false,
				error: {
					kind: 'invalid_input',
					code: 'invalid_input',
					message: 'La commande de quiz est invalide.'
				}
			};
		const input = checked.data;
		try {
			switch (input.method) {
				case 'admissionCodes':
					return { ok: true, method: input.method, value: await this.#admissionCodes(input.exclude) };
				case 'accessCode':
					return { ok: true, method: input.method, value: await this.accessCode(input.participantId) };
				case 'resolveAccessCode':
					return { ok: true, method: input.method, value: this.#resolveAccessCode(input.code) };
				case 'claimAccessCode': {
					const admission = this.admissionState(input.actor);
					await this.#execute(
						input.actor,
						{ type: admission.joined ? 'reconnect' : 'join', requestId: crypto.randomUUID() },
						false,
						undefined,
						input.code
					);
					await this.#broadcast(input.actor.participantId);
					return { ok: true, method: input.method, value: { joined: true } };
				}
				case 'initialize':
					return { ok: true, method: input.method, value: await this.initialize(input.input) };
				case 'teacherState':
					return { ok: true, method: input.method, value: await this.teacherState() };
				case 'reportGrade':
					return {
						ok: true,
						method: input.method,
						value: await this.reportGrade({ teacher: input.teacher, input: input.input })
					};
				case 'reportDelegatedGrade':
					return {
						ok: true,
						method: input.method,
						value: await this.reportDelegatedGrade({ principal: input.principal, input: input.input })
					};
				case 'replayTeacherCommand':
					return {
						ok: true,
						method: input.method,
						value: this.replayTeacherCommand({ command: input.command, owner: input.owner })
					};
				case 'command':
					return {
						ok: true,
						method: input.method,
						value: await this.command(input.actor, input.command, input.delegated, input.uninitializedLobby)
					};
				case 'createRetake':
					return { ok: true, method: input.method, value: await this.createRetake(input.input) };
				case 'participantState':
					return {
						ok: true,
						method: input.method,
						value: await this.participantState(input.actor)
					};
				case 'admissionState':
					return { ok: true, method: input.method, value: this.admissionState(input.actor) };
				case 'eraseParticipant':
					return {
						ok: true,
						method: input.method,
						value: await this.eraseParticipant(input.participantId, input.retirement)
					};
				case 'purge':
					await this.purge();
					return { ok: true, method: input.method, value: null };
			}
		} catch (cause) {
			if (isHttpError(cause)) {
				const failure = quizRoomRpcErrorSchema.safeParse({
					kind: 'http',
					status: cause.status,
					message: cause.body.message
				});
				return {
					ok: false,
					error: failure.success
						? failure.data
						: { kind: 'http', status: 503, message: 'Le transfert des notes est temporairement indisponible.' }
				};
			}
			if (cause instanceof QuizSessionError)
				return {
					ok: false,
					error: { kind: 'domain', code: cause.code, message: cause.message }
				};
			if (cause instanceof Error) {
				const code = quizRoomErrorCodeSchema.safeParse(cause.message);
				if (code.success) return { ok: false, error: { kind: 'room', code: code.data, message: code.data } };
			}
			throw cause;
		}
	}

	async initialize(input: QuizRoomInput, sourceSessionId: string | null = null): Promise<QuizTeacherProjection> {
		const candidate = createQuizSession(input);
		candidate.sourceSessionId = idSchema.nullable().parse(sourceSessionId);
		if (candidate.sourceSessionId === candidate.id) throw new Error('quiz_room_identity_conflict');
		const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(initializationSnapshot(candidate)));
		const fingerprint = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
		const erasedKeys = await Promise.all(candidate.participants.map((entry) => erasedKeyFor(entry.id)));
		const initialized = this.ctx.storage.transactionSync(() => {
			if (this.ctx.storage.kv.get<boolean>(purgedKey)) throw new Error('quiz_room_purged');
			const existing = this.ctx.storage.kv.get<string>(stateKey);
			if (existing && this.ctx.storage.kv.get<string>(initializationKey) !== fingerprint)
				throw new Error('quiz_room_identity_conflict');
			if (!existing) {
				candidate.participants = candidate.participants.filter(
					(_, index) => !this.ctx.storage.kv.get(erasedKeys[index])
				);
				this.#writeState(candidate);
				this.ctx.storage.kv.put(initializationKey, fingerprint);
			}
			return !existing;
		});
		if (initialized) this.#storedState = candidate;
		await this.#settle();
		return projectQuizSessionForTeacher(this.#load(), Date.now());
	}

	async createRetake(input: QuizRetakeCreate): Promise<QuizTeacherProjection> {
		const retake = createQuizRetakeSession(this.#load(), input);
		// Adapter 8 cannot discover this custom RPC class during a clean type generation.
		const rooms = this.env.QUIZ_ROOMS as DurableObjectNamespace<QuizRoom>;
		return rooms.getByName(retake.id).initialize(
			{
				id: retake.id,
				content: retake.content,
				roster: retake.participants.map(({ id, name }) => ({ id, name })),
				shuffleSeed: input.shuffleSeed,
				createdAt: retake.createdAt
			},
			retake.sourceSessionId
		);
	}

	async purge() {
		if (!this.ctx.storage.kv.get<boolean>(purgedKey)) {
			if (this.#load().status !== 'closed')
				throw new QuizSessionError('invalid_state', 'Clôturez la salle avant de la supprimer.');
			for (const socket of this.ctx.getWebSockets()) socket.close(1001, 'Session removed');
			this.ctx.storage.transactionSync(() => {
				const keys = Array.from(this.ctx.storage.kv.list(), ([key]) => key);
				for (const key of keys) this.ctx.storage.kv.delete(key);
				// A retried SQL opening must never recreate an annually purged room.
				this.ctx.storage.kv.put(purgedKey, true);
			});
			this.#storedState = undefined;
		}
		await this.ctx.storage.deleteAlarm();
		await this.ctx.storage.sync();
	}

	async eraseParticipant(value: string, retirement?: QuizLobbyRetirement) {
		const participantId = idSchema.parse(value);
		if (retirement) {
			const rooms = this.env.QUIZ_ROOMS as DurableObjectNamespace<QuizRoom>;
			if (!rooms.idFromName(retirement.id).equals(this.ctx.id)) throw new Error('quiz_room_identity_conflict');
		}
		const erasedKey = await erasedKeyFor(participantId);
		let retired = false;
		const changed = this.ctx.storage.transactionSync(() => {
			if (this.ctx.storage.kv.get(purgedKey)) return false;
			if (!this.ctx.storage.kv.get(erasedKey)) this.ctx.storage.kv.put(erasedKey, true);
			this.#revokeAccessCode(participantId);
			const previous = this.ctx.storage.kv.get(stateKey) ? this.#load() : undefined;
			const erased = previous && eraseQuizParticipant(previous, participantId);
			const next = retirement ? retireEmptyQuizLobby(erased, retirement, Date.now()) : erased;
			retired = next?.status === 'closed' && next.startedAt === null && !next.participants.length;
			if (!next || next === previous) return false;
			this.#writeState(next, previous);
			return next;
		});
		if (changed) this.#storedState = changed;
		for (const socket of this.ctx.getWebSockets()) {
			const connection = quizRoomConnectionSchema.safeParse(socket.deserializeAttachment());
			if (
				connection.success &&
				connection.data.actor.kind === 'participant' &&
				connection.data.actor.participantId === participantId
			) {
				socket.serializeAttachment(null);
				socket.close(1008, 'Participation removed');
			}
		}
		if (changed) {
			await this.#settle();
			await this.#broadcast();
		} else await this.ctx.storage.sync();
		return retirement || retired ? { retired } : null;
	}

	async command(
		actor: QuizSessionActor,
		command: QuizSessionCommand,
		delegated?: QuizDelegatedRoomGuard,
		uninitializedLobby?: QuizLobbyRetirement
	) {
		if (
			delegated &&
			(actor.kind !== 'teacher' ||
				!quizDelegatedRoomGuardSchema.safeParse(delegated).success ||
				!quizDelegatedRoomCommandSchema.safeParse(command).success)
		)
			error(422, 'Cette commande ne relève pas du pilotage enseignant.');
		if (uninitializedLobby) {
			if (actor.kind !== 'teacher' || command.type !== 'abandon_lobby' || delegated)
				error(422, 'Cette commande ne relève pas du pilotage enseignant.');
			uninitializedLobby = quizLobbyRetirementSchema.parse(uninitializedLobby);
			const rooms = this.env.QUIZ_ROOMS as DurableObjectNamespace<QuizRoom>;
			if (!rooms.idFromName(uninitializedLobby.id).equals(this.ctx.id)) throw new Error('quiz_room_identity_conflict');
		}
		const response = await this.#execute(actor, command, false, delegated, undefined, uninitializedLobby);
		await this.#broadcast(actor.kind === 'participant' ? actor.participantId : undefined);
		return response;
	}

	replayTeacherCommand(value: unknown) {
		const checked = quizDelegatedRoomReplaySchema.safeParse(value);
		if (!checked.success) error(422, 'La commande de quiz est invalide.');
		return replayDelegatedQuizRoomCommand(this.#load(), checked.data.command, checked.data.owner);
	}

	async teacherState() {
		await this.#expire();
		return projectQuizSessionForTeacher(this.#load(), Date.now());
	}

	async reportGrade(value: unknown) {
		const checked = quizGradeTransferSchema.safeParse(value);
		if (!checked.success) error(422, 'Le transfert de note est invalide.');
		const { teacher, input } = checked.data;
		return this.#withGradeDatabase(input.runId, async (db) => {
			if (!(await isQuizTeacherAuthorized(db, { ...teacher, runId: input.runId }))) error(403, 'Accès refusé.');
			return reportQuizRoomGrade(db, teacher.teacherId, projectQuizSessionForTeacher(this.#load(), Date.now()), input);
		});
	}

	async reportDelegatedGrade(value: unknown) {
		const checked = quizDelegatedGradeTransferSchema.safeParse(value);
		if (!checked.success) error(422, 'Le transfert de note est invalide.');
		const { principal, input } = checked.data;
		return this.#withGradeDatabase(input.runId, (db) =>
			reportGrantQuizRoomGrade(db, principal, () => projectQuizSessionForTeacher(this.#load(), Date.now()), input)
		);
	}

	#withGradeDatabase = async <T>(runId: string, operation: (db: Database) => Promise<T>): Promise<T> => {
		const state = this.#load();
		const rooms = this.env.QUIZ_ROOMS as DurableObjectNamespace<QuizRoom>;
		if (state.status !== 'closed' || state.id !== runId || !rooms.idFromName(runId).equals(this.ctx.id))
			error(409, 'La salle ou les notes ont changé. Actualisez avant de réessayer.');
		const settings = z.object({ TURSO_DATABASE_URL: z.string(), TURSO_AUTH_TOKEN: z.string() }).safeParse(this.env);
		if (!settings.success) error(503, 'Le transfert des notes doit être configuré.');
		let client: ReturnType<typeof createTursoClient> | undefined;
		try {
			client = createTursoClient(settings.data.TURSO_DATABASE_URL, settings.data.TURSO_AUTH_TOKEN);
			return await operation(createDatabase(client));
		} catch (cause) {
			if (isHttpError(cause)) throw cause;
			console.error(
				JSON.stringify({ event: 'campus.private.unavailable', phase: 'operation', reason: privateFailureReason(cause) })
			);
			error(503, 'Le transfert des notes est temporairement indisponible.');
		} finally {
			client?.close();
		}
	};

	admissionState(actor: ParticipantActor) {
		const parsed = quizSessionActorSchema.parse(actor);
		if (parsed.kind !== 'participant') throw new Error('quiz_participant_required');
		const state = this.#load();
		if (state.revokedCredentialHashes.includes(parsed.credentialHash))
			throw new QuizSessionError('credentials_conflict', 'Cet étudiant est déjà lié à un autre accès.');
		const bound = state.participants.find((entry) => entry.credentialHash === parsed.credentialHash);
		const participant = state.participants.find((entry) => entry.id === parsed.participantId);
		return {
			joined: bound !== undefined,
			participantId: bound?.id ?? null,
			available:
				participant !== undefined &&
				(participant.credentialHash === null || participant.credentialHash === parsed.credentialHash)
		};
	}

	async accessCode(participantId: string) {
		const state = this.#load();
		if (state.status === 'closed' || !state.participants.some(({ id }) => id === participantId))
			error(404, 'Admission indisponible.');
		const code = this.ctx.storage.transactionSync(() => this.#codeFor(participantId));
		await this.ctx.storage.sync();
		return code;
	}

	#codeFor = (participantId: string) => {
		const key = 'admission-participant:' + participantId;
		const existing = this.ctx.storage.kv.get<string>(key);
		if (existing) return existing;
		let next = createQuizAccessCode();
		while (this.ctx.storage.kv.get('admission-code:' + next)) next = createQuizAccessCode();
		this.ctx.storage.kv.put(key, next);
		this.ctx.storage.kv.put('admission-code:' + next, participantId);
		return next;
	};

	#admissionCodes = async (excluded: string[]) => {
		const state = this.#load();
		if (state.status !== 'lobby') error(409, 'L’épreuve a déjà commencé.');
		const excludedIds = new Set(excluded);
		const codes = this.ctx.storage.transactionSync(() =>
			state.participants
				.filter(({ id, status }) => status === 'not_joined' && !excludedIds.has(id))
				.map(({ id }) => ({ id, code: this.#codeFor(id) }))
		);
		await this.ctx.storage.sync();
		return codes;
	};

	#resolveAccessCode = (code: string) => {
		const state = this.#load();
		const id = this.ctx.storage.kv.get<string>('admission-code:' + code);
		if (!id || state.status === 'closed' || !state.participants.some((entry) => entry.id === id))
			error(403, 'Code individuel invalide ou expiré. Vérifiez-le avec l’enseignant.');
		return id;
	};

	#revokeAccessCode = (id: string) => {
		const key = 'admission-participant:' + id;
		const code = this.ctx.storage.kv.get<string>(key);
		if (code) {
			this.ctx.storage.kv.delete('admission-code:' + code);
			this.ctx.storage.kv.delete(key);
		}
	};

	async participantState(actor: ParticipantActor) {
		const parsedActor = quizSessionActorSchema.parse(actor);
		if (parsedActor.kind !== 'participant') throw new Error('quiz_participant_required');
		await this.#expire();
		return projectQuizSessionForParticipant(this.#load(), parsedActor, Date.now());
	}

	override fetch(request: Request): Promise<Response> {
		// Enter the input gate before any await: already admitted events are not gated retroactively.
		return this.ctx.blockConcurrencyWhile(() => this.#upgradeRequest(request));
	}

	#upgradeRequest = async (request: Request): Promise<Response> => {
		if (request.method !== 'GET' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
			return new Response(null, { status: 426 });
		// Only the authenticated application gateway may construct these internal headers.
		const connection = connectionFromRequest(request, Date.now());
		if (!connection) return new Response(null, { status: 403 });
		if (!(await this.#authorized(connection))) return new Response(null, { status: 403 });
		// Keep the reconnect, durable commit and socket acceptance in one admission gate.
		// Otherwise two handshakes can replace each other's actor while awaiting persistence.
		const response = await this.#acceptConnection(connection);
		if (response.status === 101 && connection.actor.kind === 'participant')
			await this.#broadcast(
				connection.actor.participantId,
				this.ctx.getWebSockets().find((socket) => {
					const attached = quizRoomConnectionSchema.safeParse(socket.deserializeAttachment());
					return (
						socket.readyState === 1 &&
						attached.success &&
						attached.data.actor.kind === 'participant' &&
						connection.actor.kind === 'participant' &&
						attached.data.actor.connectionId === connection.actor.connectionId
					);
				})
			);
		return response;
	};

	#acceptConnection = async (connection: QuizRoomConnection): Promise<Response> => {
		await this.#expire();
		let view;
		try {
			if (connection.actor.kind === 'participant')
				await this.#execute(connection.actor, { type: 'reconnect', requestId: crypto.randomUUID() }, true);
			view = projectForActor(this.#load(), connection.actor, Date.now());
		} catch (cause) {
			if (cause instanceof QuizSessionError) return new Response(null, { status: 403 });
			throw cause;
		}
		const pair = new WebSocketPair();
		const [client, server] = Object.values(pair);
		this.ctx.acceptWebSocket(server);
		server.serializeAttachment(connection);
		if (connection.expiresAt <= Date.now()) {
			server.close(1008, 'Participation expired');
			return new Response(null, { status: 403 });
		}
		server.send(JSON.stringify({ type: 'state', view }));
		if (connection.actor.kind === 'participant') {
			for (const previous of this.ctx.getWebSockets()) {
				if (previous === server) continue;
				const old = quizRoomConnectionSchema.safeParse(previous.deserializeAttachment());
				if (
					old.success &&
					old.data.actor.kind === 'participant' &&
					old.data.actor.participantId === connection.actor.participantId
				)
					previous.close(1008, 'Connection replaced');
			}
		}
		return new Response(null, {
			status: 101,
			webSocket: client,
			headers: { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' }
		});
	};

	override async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
		const connection = this.#connection(socket);
		if (!connection) return;
		if (typeof message !== 'string' || new TextEncoder().encode(message).byteLength > maxMessageBytes) {
			socket.close(1009, 'Message too large');
			return;
		}
		let command;
		try {
			const parsed = quizSessionCommandSchema.safeParse(JSON.parse(message));
			if (!parsed.success) {
				socket.send(JSON.stringify({ type: 'error', code: 'invalid_command' }));
				return;
			}
			command = parsed.data;
		} catch {
			socket.send(JSON.stringify({ type: 'error', code: 'invalid_command' }));
			return;
		}
		if (connection.actor.kind === 'teacher' || !participantSocketCommands.has(command.type)) {
			socket.send(JSON.stringify({ type: 'error', code: 'forbidden', requestId: command.requestId }));
			return;
		}
		try {
			const result = await this.#execute(connection.actor, command);
			socket.send(JSON.stringify({ type: 'ack', ...result }));
			await this.#broadcast(connection.actor.kind === 'participant' ? connection.actor.participantId : undefined);
		} catch (cause) {
			if (cause instanceof QuizSessionError) {
				socket.send(JSON.stringify({ type: 'error', code: cause.code, requestId: command.requestId }));
			} else {
				socket.close(1011, 'Answer not confirmed');
			}
		}
	}

	override async webSocketClose(socket: WebSocket) {
		await this.#disconnect(socket);
	}

	override async webSocketError(socket: WebSocket) {
		await this.#disconnect(socket);
	}

	override async alarm() {
		if (this.ctx.storage.kv.get<boolean>(purgedKey)) return;
		await this.#expire();
		await this.#broadcast();
	}

	#load = (): QuizSessionState => {
		if (this.#storedState) return this.#storedState;
		if (this.#readKey<boolean>(purgedKey)) throw new Error('quiz_room_purged');
		const raw = this.#readKey<string>(stateKey);
		if (!raw) throw new Error('quiz_room_not_initialized');
		const record: QuizRoomRecord = JSON.parse(raw);
		this.#storedState = {
			...record.state,
			content: this.#readRequired<QuizSessionState['content']>(contentKey),
			participants: record.participantIds.map((id) => this.#readRequired(`${participantKeyPrefix}${id}`)),
			excludedParticipants: record.excludedParticipantIds.map((id) =>
				this.#readRequired(`${participantKeyPrefix}${id}`)
			)
		};
		return this.#storedState;
	};

	#readKey = <T>(key: string) => {
		this.observeRoomStorage?.('read', key, 0);
		return this.ctx.storage.kv.get<T>(key);
	};

	#readRequired = <T>(key: string): T => {
		const raw = this.#readKey<string>(key);
		if (raw === undefined) throw new Error('quiz_room_storage_incomplete');
		return JSON.parse(raw) as T;
	};

	#writeState = (state: QuizSessionState, previous?: QuizSessionState) => {
		if (state === previous) return;
		const { content, participants, excludedParticipants, ...metadata } = state;
		const record: QuizRoomRecord = {
			storageVersion: 1,
			state: metadata,
			participantIds: participants.map(({ id }) => id),
			excludedParticipantIds: excludedParticipants.map(({ id }) => id)
		};
		const original = new Map(
			previous && [...previous.participants, ...previous.excludedParticipants].map((entry) => [entry.id, entry])
		);
		if (content !== previous?.content) this.#writeKey(contentKey, content);
		for (const participant of [...participants, ...excludedParticipants]) {
			if (participant !== original.get(participant.id))
				this.#writeKey(`${participantKeyPrefix}${participant.id}`, participant);
			original.delete(participant.id);
		}
		for (const id of original.keys()) this.ctx.storage.kv.delete(`${participantKeyPrefix}${id}`);
		this.#writeKey(stateKey, record);
	};

	#writeKey = (key: string, value: unknown) => {
		const serialized = JSON.stringify(value);
		this.observeRoomStorage?.('serialize', key, new TextEncoder().encode(serialized).byteLength);
		this.ctx.storage.kv.put(key, serialized);
	};

	#execute = async (
		actor: QuizSessionActor,
		command: QuizSessionCommand,
		socketValidated = false,
		delegated?: QuizDelegatedRoomGuard,
		accessCode?: string,
		uninitializedLobby?: QuizLobbyRetirement
	) => {
		const parsedActor = quizSessionActorSchema.parse(actor);
		let parsedCommand = quizSessionCommandSchema.parse(command);
		const rosterKeys =
			parsedCommand.type === 'set_roster'
				? await Promise.all(parsedCommand.roster.map((entry) => erasedKeyFor(entry.id)))
				: [];
		const now = Date.now();
		const result = this.ctx.storage.transactionSync(() => {
			const recovered =
				uninitializedLobby && !this.ctx.storage.kv.get(stateKey) && !this.ctx.storage.kv.get(purgedKey)
					? createEmptyQuizLobby(uninitializedLobby)
					: undefined;
			const previous = recovered ?? this.#load();
			if (
				accessCode &&
				(parsedActor.kind !== 'participant' || this.#resolveAccessCode(accessCode) !== parsedActor.participantId)
			)
				error(403, 'Code individuel invalide ou expiré.');
			if (parsedCommand.type === 'set_roster')
				parsedCommand = {
					...parsedCommand,
					roster: parsedCommand.roster.filter((_, index) => !this.ctx.storage.kv.get(rosterKeys[index]))
				};
			const transition = applyQuizSessionCommand(previous, parsedActor, parsedCommand, now, delegated);
			if (
				transition.receipt.sessionRevision > previous.revision &&
				(parsedCommand.type === 'remove_lobby' ||
					parsedCommand.type === 'remove_expected' ||
					parsedCommand.type === 'replace_device')
			)
				this.#revokeAccessCode(parsedCommand.participantId);
			if (parsedCommand.type === 'abandon_lobby' && transition.state.status === 'closed') {
				for (const participant of previous.participants) this.#revokeAccessCode(participant.id);
			}
			// HTTP admission claims an identity, not a working realtime connection.
			if (parsedActor.kind === 'participant' && ['join', 'reconnect'].includes(parsedCommand.type)) {
				const participants = transition.state.participants.map((entry) =>
					entry.id === parsedActor.participantId && entry.connected !== socketValidated
						? { ...entry, connected: socketValidated }
						: entry
				);
				if (participants.some((entry, index) => entry !== transition.state.participants[index]))
					transition.state = { ...transition.state, participants };
			}
			this.#writeState(transition.state, recovered ? undefined : previous);
			return transition;
		});
		// Publish only committed synchronous transactions. After an await, readers use the latest snapshot.
		this.#storedState = result.state;
		await this.#settle();
		return {
			receipt: result.receipt,
			view: projectForActor(this.#load(), parsedActor, Date.now()),
			...(result.review ? { review: result.review } : {})
		};
	};

	#expire = async () => {
		this.#storedState = this.ctx.storage.transactionSync(() => {
			const state = this.#load();
			const expired = expireQuizSession(state, Date.now());
			this.#writeState(expired, state);
			return expired;
		});
		await this.#settle();
	};

	#settle = async () => {
		const scheduled = await this.ctx.storage.getAlarm();
		const deadline = getQuizSessionDeadline(this.#load());
		if (deadline !== scheduled) {
			if (deadline === null) await this.ctx.storage.deleteAlarm();
			else await this.ctx.storage.setAlarm(deadline);
		}
		// Confirmation is emitted only after the durable commit, never from memory alone.
		try {
			await this.ctx.storage.sync();
		} catch (cause) {
			this.#storedState = undefined;
			throw cause;
		}
	};

	#connection = (socket: WebSocket): QuizRoomConnection | null => {
		const parsed = quizRoomConnectionSchema.safeParse(socket.deserializeAttachment());
		if (!parsed.success || parsed.data.expiresAt <= Date.now()) {
			socket.close(1008, 'Participation expired');
			return null;
		}
		return parsed.data;
	};

	#authorized = async (connection: QuizRoomConnection): Promise<boolean> => {
		if (connection.expiresAt <= Date.now()) return false;
		if (connection.actor.kind !== 'teacher') return true;
		if (!connection.teacher) return false;
		try {
			const allowed = await this.ctx.exports.QuizAuthorization.canReadTeacher({
				...connection.teacher,
				runId: this.#load().id
			});
			return allowed === true && connection.expiresAt > Date.now();
		} catch {
			return false;
		}
	};

	#broadcast = async (participantId?: string, skipSocket?: WebSocket) => {
		const permissions = new Map<string, Promise<boolean>>();
		for (const socket of this.ctx.getWebSockets()) {
			if (socket === skipSocket) continue;
			const connection = this.#connection(socket);
			if (!connection) continue;
			if (participantId && connection.actor.kind === 'participant' && connection.actor.participantId !== participantId)
				continue;
			try {
				if (connection.actor.kind === 'teacher') {
					const key = JSON.stringify(connection.teacher);
					let permission = permissions.get(key);
					if (!permission) {
						permission = this.#authorized(connection);
						permissions.set(key, permission);
					}
					if (!(await permission) || connection.expiresAt <= Date.now()) {
						socket.close(1008, 'Access revoked');
						continue;
					}
				}
				// Authorization may yield; never broadcast a snapshot predating a replacement.
				const view = projectForActor(this.#load(), connection.actor, Date.now());
				socket.send(JSON.stringify({ type: 'state', view }));
			} catch (cause) {
				socket.close(
					1008,
					cause instanceof QuizSessionError && cause.code === 'connection_conflict'
						? 'Connection replaced'
						: 'Access revoked'
				);
			}
		}
	};

	#disconnect = async (socket: WebSocket) => {
		if (!this.ctx.storage.kv.get(stateKey)) return;
		const parsed = quizRoomConnectionSchema.safeParse(socket.deserializeAttachment());
		if (!parsed.success) return;
		const connection = parsed.data;
		if (connection.actor.kind !== 'participant') return;
		// A delayed close from an older transport must not disconnect its replacement.
		if (
			this.ctx.getWebSockets().some((other) => {
				if (other === socket || other.readyState !== 1) return false;
				const attached = quizRoomConnectionSchema.safeParse(other.deserializeAttachment());
				return (
					attached.success &&
					attached.data.expiresAt > Date.now() &&
					attached.data.actor.kind === 'participant' &&
					connection.actor.kind === 'participant' &&
					attached.data.actor.participantId === connection.actor.participantId &&
					attached.data.actor.connectionId === connection.actor.connectionId
				);
			})
		)
			return;
		try {
			await this.#execute(connection.actor, { type: 'disconnect', requestId: crypto.randomUUID() });
			await this.#broadcast(connection.actor.participantId);
		} catch (cause) {
			if (!(cause instanceof QuizSessionError)) throw cause;
		}
	};
}
