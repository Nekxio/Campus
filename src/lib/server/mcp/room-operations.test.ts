import { confirmQuizZeros } from '../../domain/testing/quiz-close.js';
import { createClient } from '@libsql/client';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as database from '../db/index.js';
import { createDatabase, type Database } from '../db/index.js';
import * as schema from '../db/schema.js';
import { seedFoundationFixtures } from '../db/testing/fixtures.js';
import { seedNativeQuizFixtures } from '../db/testing/quiz-fixtures.js';
import { decidePublication, getPublicationReview } from '../teaching/publications.js';
import { QuizRoom } from '../quizzes/room.js';
import { createDelegatedQuizRoomResolver } from '../quizzes/delegated-room.js';
import { quizRoomCommandInput, quizRoomOperations, type QuizRoomPrincipal } from './room-operations.js';
import { accountOperations } from './account-tools.js';
import type { QuizDelegatedRoomCommand } from '../../domain/quiz-session.js';
import { listTeacherActivity, teacherActivityGrantId, withTeacherActivity } from './activity.js';

const { namespace, mode } = vi.hoisted(() => ({
	namespace: { idFromName: vi.fn(), get: vi.fn(), getByName: vi.fn() },
	mode: { dev: true }
}));
vi.mock('$app/env', () => ({
	get dev() {
		return mode.dev;
	}
}));
vi.mock('cloudflare:workers', () => ({
	env: { QUIZ_ROOMS: namespace },
	DurableObject: class {
		constructor(
			readonly ctx: unknown,
			readonly env: unknown
		) {}
	}
}));

let client: ReturnType<typeof createClient>;
let db: Database;
let ids: Awaited<ReturnType<typeof seedFoundationFixtures>>;
let quiz: Awaited<ReturnType<typeof seedNativeQuizFixtures>>;
let principal: QuizRoomPrincipal;
let rooms: Map<string, QuizRoom>;
const roomScopes = [
	'modules:read',
	'quiz-rooms:read',
	'quiz-rooms:control',
	'grades:read',
	'grades:write',
	'offline_access'
];
const identifier = (name: string) => ({ equals: (other: { name: string }) => other.name === name, name });
const getRoom = (runId: string) => {
	const old = rooms.get(runId);
	if (old) return old;
	const records = new Map<string, unknown>();
	let alarm: number | null = null;
	const storage = {
		kv: { get: records.get.bind(records), put: records.set.bind(records), delete: records.delete.bind(records) },
		transactionSync: <T>(operation: () => T) => operation(),
		getAlarm: async () => alarm,
		setAlarm: async (value: number) => {
			alarm = value;
		},
		deleteAlarm: async () => {
			alarm = null;
		},
		sync: async () => {}
	};
	const context = { id: identifier(runId), getWebSockets: () => [], setWebSocketAutoResponse: () => {}, storage };
	const room = new QuizRoom(
		context as unknown as DurableObjectState,
		{
			QUIZ_ROOMS: namespace,
			TURSO_DATABASE_URL: 'https://fictional-room.invalid',
			TURSO_AUTH_TOKEN: 'fictional-test-only'
		} as unknown as Cloudflare.Env
	);
	rooms.set(runId, room);
	return room;
};

const openInput = () => ({ id: quiz.runId, quizId: quiz.quizId, expectedQuizRevision: quiz.quizRevision });
const roomOperationsFor = (actor = principal) =>
	quizRoomOperations(db, actor, createDelegatedQuizRoomResolver(db, actor));
const participant = () => ({
	kind: 'participant' as const,
	participantId: quiz.roster[0].id,
	credentialHash: 'a'.repeat(64),
	connectionId: crypto.randomUUID()
});

beforeEach(async () => {
	vi.stubGlobal('WebSocketRequestResponsePair', class {});
	client = createClient({ url: ':memory:' });
	mode.dev = true;
	db = createDatabase(client);
	await migrate(db, { migrationsFolder: './drizzle' });
	ids = await seedFoundationFixtures(db);
	await db.insert(schema.lessons).values({
		id: crypto.randomUUID(),
		contextId: ids.currentContext,
		title: 'Fictional lesson',
		startsAt: new Date(),
		endsAt: new Date(Date.now() + 60 * 60 * 1000)
	});
	rooms = new Map();
	namespace.idFromName.mockImplementation(identifier);
	namespace.get.mockImplementation(({ name }: { name: string }) => getRoom(name));
	namespace.getByName.mockImplementation(getRoom);
	quiz = await seedNativeQuizFixtures(db, {
		teacher: ids.teacher,
		publicationModule: ids.module,
		publicationContext: ids.currentContext
	});
	const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
	const sessionId = crypto.randomUUID();
	const consentId = crypto.randomUUID();
	const clientId = 'fictional-room-client';
	const reference = 'persistent:' + crypto.randomUUID();
	principal = {
		teacherId: ids.teacher,
		clientId,
		scopes: roomScopes,
		grant: { consentId, reference, sessionId, expiresAt: expiresAt.getTime() }
	};
	await db.insert(schema.session).values({
		id: sessionId,
		userId: ids.teacher,
		token: 'fictional-' + sessionId,
		expiresAt,
		updatedAt: new Date()
	});
	await db.insert(schema.passkey).values({
		id: crypto.randomUUID(),
		userId: ids.teacher,
		publicKey: 'fixture-only',
		credentialID: 'fictional-' + crypto.randomUUID(),
		counter: 0,
		deviceType: 'singleDevice',
		backedUp: false
	});
	await db.insert(schema.oauthClient).values({
		id: crypto.randomUUID(),
		clientId,
		redirectUris: '["http://127.0.0.1:7777/callback"]'
	});
	await db.insert(schema.oauthConsent).values({
		id: consentId,
		clientId,
		userId: ids.teacher,
		scopes: JSON.stringify(roomScopes),
		grantReference: reference,
		createdAt: new Date(),
		updatedAt: new Date()
	});
	await db.insert(schema.oauthRefreshToken).values({
		id: crypto.randomUUID(),
		token: 'fictional-' + crypto.randomUUID(),
		clientId,
		userId: ids.teacher,
		sessionId,
		referenceId: reference,
		scopes: JSON.stringify(roomScopes),
		createdAt: new Date(),
		expiresAt
	});
});

afterEach(() => {
	client.close();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const publish = async () => {
	const { selected } = await getPublicationReview(db, ids.module, ids.currentContext);
	await decidePublication(db, ids.teacher, ids.module, {
		requestId: crypto.randomUUID(),
		contextId: ids.currentContext,
		action: 'publish',
		expectedRevision: selected!.publicationRevision,
		moduleRevision: selected!.moduleRevision,
		contextRevision: selected!.contextRevision,
		classRevision: selected!.classRevision,
		confirm: true
	});
};

const start = async () => {
	const operations = roomOperationsFor();
	await publish();
	await operations.openRoom(openInput());
	const actor = participant();
	const room = getRoom(quiz.runId);
	await room.command(actor, { type: 'join', requestId: crypto.randomUUID() });
	const { view } = await operations.getRoom({ runId: quiz.runId });
	const command = {
		type: 'start' as const,
		requestId: crypto.randomUUID(),
		review: { revision: view.rosterRevision, participantIds: [actor.participantId] }
	};
	const next = await room.command(actor, {
		type: 'report_incident',
		requestId: crypto.randomUUID(),
		incident: 'focus'
	});
	expect(next.view.revision).toBeGreaterThan(view.revision);
	await operations.commandRoom({ runId: quiz.runId, command });
	return { operations, actor };
};

it('advertises only the strict teacher command contract and requires a reviewed cohort', () => {
	for (const type of ['join', 'reconnect', 'set_roster', 'save_answers', 'submit', 'consume_review', 'start'])
		expect(
			quizRoomCommandInput.safeParse({ runId: crypto.randomUUID(), command: { type, requestId: crypto.randomUUID() } })
				.success
		).toBe(false);
	expect(
		quizRoomCommandInput.safeParse({
			runId: crypto.randomUUID(),
			command: {
				type: 'start',
				requestId: crypto.randomUUID(),
				review: { revision: 1, participantIds: [crypto.randomUUID()] }
			}
		}).success
	).toBe(true);
});

it('confines exact metadata and opening to live-room rights and the current publication', async () => {
	const operations = roomOperationsFor();
	await expect(operations.openRoom(openInput())).rejects.toMatchObject({ status: 422 });
	await publish();
	const first = await operations.openRoom(openInput());
	expect(await operations.openRoom(openInput())).toMatchObject({ id: first.id, revision: first.revision });
	const room = await operations.getRoom({ runId: first.id });
	expect(room).toMatchObject({
		run: { id: first.id, quizId: quiz.quizId, contextId: quiz.contextId, sourceRunId: null },
		quiz: { id: quiz.quizId, moduleId: quiz.moduleId },
		view: { id: first.id, participants: quiz.roster.map(({ id, name }) => expect.objectContaining({ id, name })) }
	});
	expect(JSON.stringify(room)).not.toMatch(/correctOptionIds|credentialHash|gradeBaselines|openingFingerprint/);
	await expect(operations.getRoom({ runId: crypto.randomUUID() })).rejects.toMatchObject({ status: 404 });
	const draftOnly = roomOperationsFor({ ...principal, scopes: ['modules:read', 'quizzes:read', 'quizzes:write'] });
	await expect(draftOnly.getRoom({ runId: first.id })).rejects.toMatchObject({ status: 403 });
});

it('requires a new review after an answer arrives and resumes an exact persistent close after browser logout', async () => {
	const { operations, actor } = await start();
	const grantId = await teacherActivityGrantId(principal.grant.consentId, principal.grant.reference);
	const delegated = <T>(operation: () => T) =>
		withTeacherActivity(
			{
				kind: 'oauth',
				teacherId: principal.teacherId,
				grantId,
				clientId: principal.clientId
			},
			operation
		);
	const history = () => listTeacherActivity(db, principal.teacherId, { grantId });
	const command = {
		runId: quiz.runId,
		command: confirmQuizZeros((await operations.getRoom({ runId: quiz.runId })).view)
	};
	const noGradeRights = roomOperationsFor({
		...principal,
		scopes: roomScopes.filter((scope) => scope !== 'grades:write')
	});
	await expect(noGradeRights.reviewCommand(command)).rejects.toMatchObject({ status: 403 });
	await expect(operations.replayCommand(command)).resolves.toBeNull();
	const review = await operations.reviewCommand(command);
	expect(review?.impact?.question).toContain(quiz.roster[0].name);
	await expect(operations.commandRoom(command, review)).rejects.toMatchObject({ status: 409 });
	const question = quiz.content.questions[0];
	await getRoom(quiz.runId).command(actor, {
		type: 'save_answers',
		requestId: crypto.randomUUID(),
		version: 1,
		answers: [{ questionId: question.id, optionIds: question.correctOptionIds }]
	});
	const executeBefore = Date.now() + 60_000;
	const confirmationKey = '1'.repeat(64);
	await expect(operations.commandRoom(command, review, executeBefore, confirmationKey)).rejects.toMatchObject({
		status: 409
	});
	expect(await db.select().from(schema.quizGradeReceipts)).toHaveLength(0);
	command.command = confirmQuizZeros((await operations.getRoom({ runId: quiz.runId })).view);
	const refreshed = await operations.reviewCommand(command);
	expect(refreshed?.impact?.impactFingerprint).not.toBe(review?.impact?.impactFingerprint);

	await db.delete(schema.session).where(eq(schema.session.id, principal.grant.sessionId!));
	mode.dev = false;
	const localClient = new Proxy(client, {
		get(target, property) {
			if (property === 'close') return () => {};
			const member: unknown = Reflect.get(target, property, target);
			return typeof member === 'function' ? member.bind(target) : member;
		}
	});
	vi.spyOn(database, 'createTursoClient').mockReturnValue(localClient);
	const durable = getRoom(quiz.runId);
	const rpc = durable.rpc.bind(durable);
	let gradeCalls = 0;
	let gradeTransfer: unknown;
	vi.spyOn(durable, 'rpc').mockImplementation((value) => {
		if ((value as { method: string }).method === 'reportDelegatedGrade') {
			gradeTransfer = value;
			if (gradeCalls++ === 1)
				return Promise.resolve({
					ok: false,
					error: { kind: 'http', status: 503, message: 'Interrupted fictional transfer' }
				});
		}
		return rpc(value);
	});
	expect(await history()).toEqual([]);
	await expect(
		delegated(() => operations.commandRoom(command, refreshed, executeBefore, confirmationKey))
	).rejects.toMatchObject({
		status: 503
	});
	const pending = await history();
	expect(pending).toMatchObject([{ kind: 'oauth', action: 'command_quiz_room', outcome: 'cleanup_pending' }]);
	expect(await db.select().from(schema.quizGradeReceipts)).toHaveLength(1);
	await expect(operations.replayCommand(command)).rejects.toMatchObject({ status: 409 });
	await expect(operations.replayCommand(command, '2'.repeat(64))).rejects.toMatchObject({ status: 409 });
	expect(await db.select().from(schema.quizGradeReceipts)).toHaveLength(1);
	const transferred = await delegated(() => operations.replayCommand(command, confirmationKey));
	expect(transferred).toMatchObject({
		view: { status: 'closed' },
		grades: { reported: quiz.roster.length, conflicts: [] }
	});
	expect((await delegated(() => operations.replayCommand(command, confirmationKey)))?.receipt).toEqual(
		transferred?.receipt
	);
	expect(await history()).toEqual([{ ...pending[0], outcome: 'succeeded' }]);
	expect(JSON.stringify(await history())).not.toContain(actor.participantId);
	expect(await db.select().from(schema.quizGradeReceipts)).toHaveLength(quiz.roster.length);
	const reports = await db.select().from(schema.quizGradeReports);
	expect(reports.find(({ studentId }) => studentId === actor.participantId)).toMatchObject({
		points: 1,
		source: 'attempt'
	});

	const account = accountOperations(db, principal.teacherId, 'https://campus.example.test');
	const { applications } = await account.listApplications();
	const consent = applications.find(({ id }) => id === principal.grant.consentId)!;
	await account.revokeApplication({ id: consent.id, reviewedVersion: consent.reviewedVersion });
	await expect(operations.replayCommand(command, confirmationKey)).rejects.toMatchObject({ status: 403 });
	expect(await rpc(gradeTransfer)).toMatchObject({ ok: false, error: { kind: 'http', status: 403 } });
	expect(await db.select().from(schema.quizGradeReports)).toEqual(reports);
});

it('controls selected participants and opens a follow-up limited to a chosen eligible student', async () => {
	const operations = roomOperationsFor();
	await publish();
	await operations.openRoom(openInput());
	const room = getRoom(quiz.runId);
	const first = participant();
	const second = { ...participant(), participantId: quiz.roster[1].id, credentialHash: 'b'.repeat(64) };
	const join = (actor: typeof first) => room.command(actor, { type: 'join', requestId: crypto.randomUUID() });
	await join(first);
	await join(second);
	const send = async (command: QuizDelegatedRoomCommand) => {
		const input = { runId: quiz.runId, command };
		const review = await operations.reviewCommand(input);
		return operations.commandRoom(input, review, Date.now() + 60_000);
	};
	const release = await send({
		type: 'remove_lobby',
		requestId: crypto.randomUUID(),
		participantId: second.participantId
	});
	expect(release.view.participants.find(({ id }) => id === second.participantId)?.status).toBe('not_joined');
	await join({ ...second, credentialHash: 'c'.repeat(64) });
	const lobby = await room.teacherState();
	const startReceipt = await send({
		type: 'start',
		requestId: crypto.randomUUID(),
		review: { revision: lobby.rosterRevision, participantIds: [first.participantId] }
	});
	expect(startReceipt.view.participants.find(({ id }) => id === second.participantId)?.status).toBe(
		'awaiting_admission'
	);
	const admitted = await send({
		type: 'admit_late',
		requestId: crypto.randomUUID(),
		participantId: second.participantId
	});
	expect(admitted.view.participants.find(({ id }) => id === second.participantId)?.status).toBe('active');
	const extended = await send({
		type: 'add_time',
		requestId: crypto.randomUUID(),
		participantId: first.participantId,
		seconds: 60,
		expectedExtraSeconds: 0
	});
	expect(extended.view.participants.find(({ id }) => id === first.participantId)?.extraSeconds).toBe(60);
	const interrupted = await send({
		type: 'interrupt',
		requestId: crypto.randomUUID(),
		participantId: first.participantId
	});
	expect(interrupted.view.participants.find(({ id }) => id === first.participantId)).toMatchObject({
		status: 'interrupted',
		points: 0
	});
	const excluded = await send({
		type: 'remove_expected',
		requestId: crypto.randomUUID(),
		participantId: second.participantId
	});
	expect(excluded.view.participants.some(({ id }) => id === second.participantId)).toBe(false);
	await send(confirmQuizZeros(excluded.view));

	const run = { runId: quiz.runId };
	const { candidates } = await operations.getCandidates(run);
	expect(candidates.map(({ id }) => id)).not.toContain(first.participantId);
	const selected = candidates.find(({ id }) => id === quiz.roster[2].id)!;
	expect(selected.kind).toBe('absence');
	const followUp = { ...openInput(), id: crypto.randomUUID(), sourceRunId: run.runId };
	await expect(operations.openRoom({ ...followUp, participantIds: [ids.oldStudent] })).rejects.toMatchObject({
		status: 409
	});
	expect(
		(await operations.openRoom({ ...followUp, participantIds: [selected.id] })).participants.map(({ id }) => id)
	).toEqual([selected.id]);
});
