import { createHmac } from 'node:crypto';
import { createClient, type Client } from '@libsql/client';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { bindings, development, rpc, runtime } = vi.hoisted(() => ({
	bindings: {
		QUIZ_EMAIL_ENABLED: 'true',
		QUIZ_EMAIL_SIGNUP_ENABLED: '',
		QUIZ_EMAIL_SCHOOL_DOMAINS: 'school.example,legacy.example',
		RESEND_API_KEY: 'test-placeholder',
		QUIZ_EMAIL_FROM: 'Campus <quiz@example.invalid>',
		QUIZ_EMAIL_TEMPLATE_ID: 'fictional-quiz-invitation',
		QUIZ_EMAIL_SENDER_ADDRESS: 'Campus, Example City',
		QUIZ_EMAIL_UNSUBSCRIBE_SECRET: 'fictional-key-for-tests-only-00000',
		RESEND_WEBHOOK_SECRET: 'whsec_' + 'ZmljdGlvbmFs',
		ORIGIN: 'https://fixture.invalid'
	},
	development: { ORIGIN: '', TURSO_DATABASE_URL: '', TURSO_AUTH_TOKEN: '', BETTER_AUTH_SECRET: '' },
	rpc: vi.fn(),
	runtime: { withPrivateClient: vi.fn() }
}));
vi.mock('cloudflare:workers', () => ({ env: bindings }));
vi.mock('$app/env/private', () => development);
vi.mock('../quizzes/transport.js', () => ({ quizRoomTransport: () => ({ rpc }) }));
vi.mock('../auth/runtime.js', () => runtime);

import { createDatabase, type Database } from '../db/index.js';
import { instrumentDatabaseClient } from '../db/timing.js';
import { createServerTiming } from '../server-timing.js';
import * as schema from '../db/schema.js';
import { seedFoundationFixtures } from '../db/testing/fixtures.js';
import { seedPublicationFixtures } from '../db/testing/publication-fixtures.js';
import { actions, load } from '../../../routes/notifications/[action]/+page.server.js';
import { POST as webhook } from '../../../routes/api/webhooks/resend/+server.js';
import { load as loadClasses } from '../../../routes/enseignant/classes/+page.server.js';
import { quizEmailProof, readQuizEmailRequests, readQuizEmailStatuses } from './consent.js';
import { changeStudent } from '../teaching/service.js';
import { deliverQuizEmail, queueQuizEmails, readQuizEmailRoom } from './delivery.js';
import { sendQuizEmail, verifyResendEvent } from './provider.js';

let client: Client;
let db: Database;
let ids: Awaited<ReturnType<typeof seedFoundationFixtures>>;
let fetchMail: ReturnType<typeof vi.fn>;
const addresses = ['fictional-first@legacy.example', 'fictional-second@legacy.example'];
const httpAction = (
	action: 'subscribe' | 'confirm' | 'unsubscribe',
	input: Record<string, string>,
	origin = development.ORIGIN || bindings.ORIGIN
) =>
	actions.default({
		params: { action },
		url: new URL('/notifications/' + action, origin),
		getClientAddress: () => '192.0.2.1',
		request: new Request(origin + '/notifications/' + action, {
			method: 'POST',
			body: new URLSearchParams(input)
		})
	} as Parameters<typeof actions.default>[0]);
const status = async (studentId: string = ids.students[0]) =>
	(await readQuizEmailStatuses(db, ids.currentClass))[studentId];
const receiptFields = (receipt: Awaited<ReturnType<typeof httpAction>>) => {
	if (!('withdrawal' in receipt) || typeof receipt.withdrawal !== 'string') throw new Error('Missing withdrawal link.');
	const [id, token] = receipt.withdrawal.split('#')[1].split('.');
	return { id, token };
};
const subscribe = (email: string, classId = ids.currentClass) =>
	httpAction('subscribe', { classId, email, consent: 'on' });
const attachRequest = async (studentId: string, emailRequestId: string) => {
	const [student] = await db.select().from(schema.students).where(eq(schema.students.id, studentId));
	const [record] = await db.select().from(schema.classes).where(eq(schema.classes.id, student.classId));
	return changeStudent(db, student.classId, student.id, {
		name: student.name,
		expectedRevision: student.revision,
		classRevision: record.revision,
		emailRequestId
	});
};

beforeEach(async () => {
	vi.stubEnv('DEV', false);
	vi.setSystemTime(new Date('2026-12-11T12:00:00Z'));
	client = createClient({ url: ':memory:' });
	db = createDatabase(client);
	await migrate(db, { migrationsFolder: './drizzle' });
	await client.execute('PRAGMA foreign_keys = ON');
	ids = await seedPublicationFixtures(db);
	// Legacy roster entries created before teachers could only attach student requests.
	await db
		.insert(schema.quizEmailContacts)
		.values(addresses.map((email, index) => ({ email, studentId: ids.students[index], classId: ids.currentClass })));
	fetchMail = vi.fn(async () => Response.json({ id: crypto.randomUUID() }));
	vi.stubGlobal('fetch', fetchMail);
	runtime.withPrivateClient.mockImplementation((operation) => operation(client, bindings.ORIGIN));
});

afterEach(() => {
	client.close();
	vi.useRealTimers();
	vi.resetAllMocks();
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

it.each([27, 28, 31])('loads the class roster on schema %i before quiz email is available', async (version) => {
	const oldClient = createClient({ url: ':memory:' });
	try {
		const migrations = readMigrationFiles({ migrationsFolder: './drizzle' });
		await oldClient.migrate(migrations.slice(0, version + 1).flatMap(({ sql }) => sql));
		const oldIds = await seedFoundationFixtures(createDatabase(oldClient));
		runtime.withPrivateClient.mockImplementation((operation) => operation(oldClient, bindings.ORIGIN));
		const result = await loadClasses({
			url: new URL('/enseignant/classes', bindings.ORIGIN),
			locals: {
				user: { id: 'teacher', role: 'teacher' },
				session: { userId: 'teacher', expiresAt: new Date('2026-12-11T13:00:00Z') }
			}
		} as Parameters<typeof loadClasses>[0]);
		expect(result?.selected?.students).toMatchObject(oldIds.students.map((id) => ({ id })));
		expect(result?.selected?.quizEmailStatuses).toBeUndefined();
	} finally {
		oldClient.close();
	}
});

describe('quiz email consent', () => {
	it('accepts a personal address without sending email and offers an immediate web withdrawal', async () => {
		const receipt = await httpAction('subscribe', {
			classId: ids.currentClass,
			email: 'personal@example.test',
			consent: 'on'
		});
		expect(receipt).toMatchObject({
			success: true,
			withdrawal: expect.stringMatching(/^#[0-9a-f-]+\.[0-9a-f]{64}$/)
		});
		expect(fetchMail).not.toHaveBeenCalled();
		expect(await readQuizEmailRequests(db, ids.currentClass)).toMatchObject([{ email: 'personal@example.test' }]);
		expect(await httpAction('unsubscribe', receiptFields(receipt))).toMatchObject({ success: true });
		expect(await readQuizEmailRequests(db, ids.currentClass)).toEqual([]);
	});

	it('accepts preview signups with delivery disabled and preserves withdrawal when signup closes', async () => {
		const previous = { ...bindings };
		bindings.QUIZ_EMAIL_ENABLED = 'false';
		bindings.RESEND_API_KEY = '';
		bindings.QUIZ_EMAIL_SIGNUP_ENABLED = 'true';
		try {
			const email = 'personal@example.test';
			bindings.QUIZ_EMAIL_UNSUBSCRIBE_SECRET = '';
			expect(await subscribe(email)).toMatchObject({ status: 503 });
			bindings.QUIZ_EMAIL_UNSUBSCRIBE_SECRET = previous.QUIZ_EMAIL_UNSUBSCRIBE_SECRET;
			const receipt = receiptFields(await subscribe(email));
			expect(await readQuizEmailRequests(db, ids.currentClass)).toMatchObject([{ email }]);
			expect(await readQuizEmailRoom(db, bindings, crypto.randomUUID(), ids.teacher)).toMatchObject({
				enabled: false
			});
			bindings.QUIZ_EMAIL_SIGNUP_ENABLED = '';
			expect(await subscribe('another@example.test')).toMatchObject({ status: 503 });
			expect(await httpAction('unsubscribe', receipt)).toMatchObject({ success: true });
			expect(await readQuizEmailRequests(db, ids.currentClass)).toEqual([]);
			expect(fetchMail).not.toHaveBeenCalled();
		} finally {
			Object.assign(bindings, previous);
		}
	});

	it('accepts local Vite signups on the dedicated development database without delivery settings', async () => {
		const previous = { ...bindings };
		vi.stubEnv('DEV', true);
		Object.assign(development, {
			ORIGIN: 'http://localhost:5173',
			TURSO_DATABASE_URL: 'libsql://campus-dev-nekxio.aws-eu-west-1.turso.io',
			TURSO_AUTH_TOKEN: 'fictional-token',
			BETTER_AUTH_SECRET: 'fictional-development-key-'.repeat(2)
		});
		Object.assign(bindings, { QUIZ_EMAIL_ENABLED: '', QUIZ_EMAIL_UNSUBSCRIBE_SECRET: '' });
		try {
			const email = 'personal@example.test';
			const receipt = receiptFields(await subscribe(email));
			expect(await readQuizEmailRequests(db, ids.currentClass)).toMatchObject([{ email }]);
			expect(await httpAction('unsubscribe', receipt)).toMatchObject({ success: true });
			expect(
				await httpAction('subscribe', { classId: ids.currentClass, email, consent: 'on' }, bindings.ORIGIN)
			).toMatchObject({ status: 503 });

			development.TURSO_DATABASE_URL = 'libsql://different-db.example.test';
			expect(await subscribe(email)).toMatchObject({ status: 503 });
			expect(await readQuizEmailRequests(db, ids.currentClass)).toEqual([]);
			expect(await sendQuizEmail(previous, 'test-invitation', '{}')).toEqual({ state: 'failed' });
			expect(fetchMail).not.toHaveBeenCalled();
		} finally {
			Object.assign(bindings, previous);
			for (const name of Object.keys(development) as (keyof typeof development)[]) development[name] = '';
		}
	});

	it('records the agreement on an institutional match without emailing the student', async () => {
		const studentId = ids.students[2];
		await db.update(schema.students).set({ name: 'Camille DU BOIS' }).where(eq(schema.students.id, studentId));
		expect(
			await httpAction('subscribe', {
				classId: ids.currentClass,
				email: 'camille.dubois@school.example',
				consent: 'on'
			})
		).toMatchObject({ success: true });
		expect(await status(studentId)).toMatchObject({ email: 'camille.dubois@school.example', status: 'confirmed' });
		expect(fetchMail).not.toHaveBeenCalled();
	});

	it.each([
		{ DEV: false, TURSO_DATABASE_URL: 'file:///tmp/fictional.db', ORIGIN: 'http://localhost:5199' },
		{ DEV: true, TURSO_DATABASE_URL: 'libsql://db.example.test', ORIGIN: 'http://localhost:5199' },
		{ DEV: true, TURSO_DATABASE_URL: 'file:///tmp/fictional.db', ORIGIN: 'https://campus.example.test' }
	])(
		'keeps the production flag effective outside a loopback fixture ($DEV, $TURSO_DATABASE_URL, $ORIGIN)',
		async (settings) => {
			vi.stubEnv('QUIZ_EMAIL_LOCAL_PREVIEW', 'true');
			vi.stubEnv('DEV', settings.DEV);
			vi.stubEnv('TURSO_DATABASE_URL', settings.TURSO_DATABASE_URL);
			vi.stubEnv('ORIGIN', settings.ORIGIN);
			bindings.QUIZ_EMAIL_ENABLED = 'false';
			try {
				expect(await subscribe('student@example.test')).toMatchObject({ status: 503 });
			} finally {
				bindings.QUIZ_EMAIL_ENABLED = 'true';
			}
			expect(fetchMail).not.toHaveBeenCalled();
		}
	);

	it('keeps ambiguous and conflicting matches private and scoped to their published class', async () => {
		const [first, , second, duplicate] = ids.students;
		await db.update(schema.students).set({ name: 'Marie Claire DUBOIS' }).where(eq(schema.students.id, first));
		await db.update(schema.students).set({ name: 'Camille DU BOIS' }).where(eq(schema.students.id, second));
		await db.update(schema.students).set({ name: 'Camille Dubois' }).where(eq(schema.students.id, duplicate));
		for (const email of ['camille.dubois@school.example', 'marieclaire.dubois@school.example'])
			expect(await subscribe(email)).toMatchObject({ success: true, message: 'Votre formulaire a été reçu.' });
		expect(await subscribe('jeanpierre.dupont@school.example', ids.oldClass)).toMatchObject({
			success: true,
			message: 'Votre formulaire a été reçu.'
		});
		expect(await readQuizEmailRequests(db, ids.currentClass)).toMatchObject([
			{ email: 'camille.dubois@school.example' },
			{ email: 'marieclaire.dubois@school.example' }
		]);
		expect(await readQuizEmailRequests(db, ids.oldClass)).toEqual([]);
		expect(await status(first)).toMatchObject({ email: addresses[0], status: 'none' });
		expect(await status(second)).toBeUndefined();
		expect(fetchMail).not.toHaveBeenCalled();
	});

	it('moves an unmatched request through the existing student edit without losing its withdrawal link', async () => {
		const email = 'personal@example.test';
		const receipt = receiptFields(await subscribe(email));
		await expect(attachRequest(ids.oldStudent, receipt.id)).rejects.toMatchObject({ status: 409 });
		await attachRequest(ids.students[2], receipt.id);
		expect(await readQuizEmailRequests(db, ids.currentClass)).toEqual([]);
		expect(await status(ids.students[2])).toMatchObject({
			email,
			status: 'confirmed',
			consentId: receipt.id
		});
		load({ params: { action: 'unsubscribe' } } as Parameters<typeof load>[0]);
		expect(await status(ids.students[2])).toMatchObject({ status: 'confirmed' });
		expect(await httpAction('unsubscribe', receipt)).toMatchObject({ success: true });
		expect(await status(ids.students[2])).toMatchObject({ status: 'unsubscribed' });
	});

	it('replaces an address with a new student request and keeps withdrawal scoped to each address', async () => {
		const previous = receiptFields(await subscribe(addresses[0]));
		const email = 'new@example.test';
		const next = receiptFields(await subscribe(email));
		await attachRequest(ids.students[0], next.id);
		expect(await httpAction('unsubscribe', previous)).toMatchObject({ success: true });
		expect(await status()).toMatchObject({ email, status: 'confirmed', consentId: next.id });
	});

	it('requires the checkbox and protects the real withdrawal link when a request is duplicated', async () => {
		expect(await httpAction('subscribe', { classId: ids.currentClass, email: addresses[0] })).toMatchObject({
			status: 422
		});
		expect(await quizEmailProof(db, ids.currentClass)).toHaveLength(0);
		const first = receiptFields(await subscribe(addresses[0]));
		const duplicate = receiptFields(await subscribe(addresses[0]));
		expect(duplicate.id).not.toBe(first.id);
		expect(await httpAction('unsubscribe', duplicate)).toMatchObject({ success: true });
		expect(await quizEmailProof(db, ids.currentClass)).toHaveLength(1);
		expect(await status()).toMatchObject({ status: 'confirmed', consentId: first.id });
		expect(await httpAction('unsubscribe', first)).toMatchObject({ success: true });
		expect(await status()).toMatchObject({ status: 'unsubscribed' });
		expect(fetchMail).not.toHaveBeenCalled();
	});

	it('retains old proofs and withdrawal links while requiring a new signup for invitations', async () => {
		const id = crypto.randomUUID();
		await db.insert(schema.quizEmailConsents).values({
			id,
			studentId: ids.students[0],
			email: addresses[0],
			version: 'quiz-email-v1',
			disclosure: 'Fictional consent',
			requestedAt: Date.now(),
			expiresAt: Date.now() + 60_000,
			confirmedAt: Date.now()
		});
		await db
			.update(schema.quizEmailContacts)
			.set({ currentConsentId: id })
			.where(eq(schema.quizEmailContacts.studentId, ids.students[0]));
		await expect(httpAction('confirm', { token: 'a'.repeat(64) })).rejects.toMatchObject({ status: 404 });
		expect(await status()).toMatchObject({ status: 'none' });
		expect(await quizEmailProof(db, ids.currentClass)).toMatchObject([
			{ version: 'quiz-email-v1', email: addresses[0] }
		]);
		const withdrawal = createHmac('sha256', bindings.QUIZ_EMAIL_UNSUBSCRIBE_SECRET)
			.update('quiz-email-opt-out/' + id)
			.digest('hex');
		expect(await httpAction('unsubscribe', { id, token: withdrawal })).toMatchObject({ success: true });
		await subscribe(addresses[0]);
		expect(await status()).toMatchObject({ status: 'confirmed' });
	});

	it('requires the published class even when an old signup token is submitted', async () => {
		const token = 'a'.repeat(64);
		expect(await httpAction('subscribe', { token, email: addresses[0], consent: 'on' })).toMatchObject({
			status: 422
		});
		expect(await status()).toMatchObject({ status: 'none' });
		expect(await quizEmailProof(db, ids.currentClass)).toEqual([]);
		expect(fetchMail).not.toHaveBeenCalled();
	});
});

const prepareRun = async () => {
	const quizId = crypto.randomUUID();
	const runId = crypto.randomUUID();
	const options = [crypto.randomUUID(), crypto.randomUUID()];
	await db.insert(schema.quizDrafts).values({
		id: quizId,
		moduleId: ids.module,
		contextId: ids.currentContext,
		content: {
			version: 1,
			title: 'Fictional quiz',
			durationSeconds: 60,
			questions: [
				{
					id: crypto.randomUUID(),
					type: 'single',
					prompt: 'A question',
					code: '',
					codeLanguage: '',
					options: options.map((id) => ({ id, text: 'An option' })),
					correctOptionIds: options.slice(0, 1)
				}
			]
		}
	});
	await db.insert(schema.quizRuns).values({ id: runId, quizId, contextId: ids.currentContext, teacherId: ids.teacher });
	const studentId = ids.students[0];
	rpc.mockImplementation(async ({ method }) =>
		method === 'teacherState'
			? { status: 'lobby', participants: ids.students.map((id) => ({ id, name: 'Fictional', status: 'not_joined' })) }
			: [{ id: studentId, code: '23456789' }]
	);
	const receipt = receiptFields(await subscribe(addresses[0]));
	const selection = [{ studentId, consentId: receipt.id }];
	const sendBatch = vi.fn();
	const env = {
		...bindings,
		QUIZ_EMAIL_QUEUE: { sendBatch } as unknown as Queue<{ studentId: string; runId: string }>
	};
	return { job: { runId, studentId }, env, sendBatch, selection, receipt };
};

describe('queued quiz email', () => {
	it('sends a single invitation from the recorded agreement when a batch is retried', async () => {
		const { job, env, sendBatch, selection, receipt } = await prepareRun();
		const timing = createServerTiming();
		const room = await readQuizEmailRoom(
			createDatabase(instrumentDatabaseClient(client, timing)),
			env,
			job.runId,
			ids.teacher
		);
		expect(Number(/desc="(\d+) calls"/.exec(timing.header())?.[1])).toBeLessThanOrEqual(6);
		expect(room.participants).toHaveLength(1);
		expect(room.participants[0]).toMatchObject({
			id: job.studentId,
			email: addresses[0],
			homonym: true,
			consentId: receipt.id
		});
		await expect(
			queueQuizEmails(db, env, job.runId, ids.teacher, [{ studentId: ids.students[1], consentId: receipt.id }])
		).rejects.toMatchObject({ status: 409 });
		expect(sendBatch).not.toHaveBeenCalled();
		expect(fetchMail).not.toHaveBeenCalled();
		await queueQuizEmails(db, env, job.runId, ids.teacher, selection);
		await queueQuizEmails(db, env, job.runId, ids.teacher, selection);
		expect(await quizEmailProof(db, ids.currentClass)).toMatchObject([{ confirmedAt: null, method: 'signup-form' }]);
		expect(sendBatch).toHaveBeenCalledWith([{ body: job }]);
		await deliverQuizEmail(db, env, job);
		await deliverQuizEmail(db, env, job);
		expect(fetchMail).toHaveBeenCalledTimes(1);
		const [, request] = fetchMail.mock.calls[0];
		expect(JSON.parse(request.body)).toEqual({
			from: env.QUIZ_EMAIL_FROM,
			to: [addresses[0]],
			template: {
				id: env.QUIZ_EMAIL_TEMPLATE_ID,
				variables: {
					QUIZ_LINK: expect.stringMatching(
						new RegExp(`^https://fixture\\.invalid/modules/[^/]+/quiz/${job.runId}#code=23456789$`)
					),
					QUIZ_CODE: '2345-6789',
					CAMPUS_WITHDRAWAL_LINK: `${env.ORIGIN}/notifications/unsubscribe#${receipt.id}.${receipt.token}`,
					SENDER_POSTAL_ADDRESS: env.QUIZ_EMAIL_SENDER_ADDRESS
				}
			}
		});
		expect(new Headers(request.headers).get('idempotency-key')).toBe(`quiz-email/${job.runId}/${job.studentId}`);
	});

	it('does not retry a claimed delivery with a different template', async () => {
		const { job, env, selection } = await prepareRun();
		fetchMail.mockResolvedValueOnce(Response.json({}, { status: 503 }));
		await queueQuizEmails(db, env, job.runId, ids.teacher, selection);
		expect(await deliverQuizEmail(db, env, job)).toEqual(expect.any(Number));
		await deliverQuizEmail(db, { ...env, QUIZ_EMAIL_TEMPLATE_ID: 'fictional-replacement' }, job);
		expect(fetchMail).toHaveBeenCalledTimes(1);
		const [entry] = await db.select().from(schema.quizEmailDeliveries);
		expect(entry.state).toBe('failed');
	});

	it('rejects stale consent and sends nothing for a withdrawal while the invitation is queued', async () => {
		const { job, env, selection, receipt } = await prepareRun();
		await expect(
			queueQuizEmails(db, env, job.runId, ids.teacher, [{ ...selection[0], consentId: crypto.randomUUID() }])
		).rejects.toMatchObject({ status: 409 });
		expect(await status()).toMatchObject({ status: 'confirmed' });
		await queueQuizEmails(db, env, job.runId, ids.teacher, selection);
		await httpAction('unsubscribe', receipt);
		await deliverQuizEmail(db, env, job);
		expect(fetchMail).not.toHaveBeenCalled();
		const [entry] = await db.select().from(schema.quizEmailDeliveries);
		expect(entry.state).toBe('failed');
	});

	it('allows another batch for a late student and blocks any queued send after the start', async () => {
		const { job, env, sendBatch, selection } = await prepareRun();
		await queueQuizEmails(db, env, job.runId, ids.teacher, selection);
		const second = receiptFields(await subscribe(addresses[1]));
		const late = { runId: job.runId, studentId: ids.students[1] };
		await queueQuizEmails(db, env, job.runId, ids.teacher, [{ studentId: late.studentId, consentId: second.id }]);
		expect(sendBatch).toHaveBeenLastCalledWith([{ body: late }]);
		rpc.mockResolvedValue({ status: 'running', participants: [] });
		await expect(queueQuizEmails(db, env, job.runId, ids.teacher, selection)).rejects.toMatchObject({ status: 409 });
		await deliverQuizEmail(db, env, late);
		expect(fetchMail).not.toHaveBeenCalled();
	});
	it.each([
		{ type: 'email.complained', state: 'complained' },
		{ type: 'email.bounced', state: 'bounced', bounce: { type: 'Permanent' } },
		{ type: 'email.suppressed', state: 'suppressed' }
	])(
		'records $type on the student and delivery without retaining an independent address',
		async ({ type, state, ...eventData }) => {
			const { job, env, selection } = await prepareRun();
			await queueQuizEmails(db, env, job.runId, ids.teacher, selection);
			await deliverQuizEmail(db, env, job);
			const [sent] = await db.select().from(schema.quizEmailDeliveries);
			const body = JSON.stringify({ type, data: { email_id: sent.providerId, ...eventData } });
			const timestamp = Math.floor(Date.now() / 1000).toString();
			const signature = createHmac('sha256', Buffer.from(bindings.RESEND_WEBHOOK_SECRET.slice(6), 'base64'))
				.update('test-id.' + timestamp + '.' + body)
				.digest('base64');
			const headers = new Headers({
				'svix-id': 'test-id',
				'svix-timestamp': timestamp,
				'svix-signature': 'v1,' + signature
			});
			expect(await verifyResendEvent(headers, body + ' ', bindings.RESEND_WEBHOOK_SECRET)).toBe(false);
			const execute = () =>
				webhook({
					request: new Request(bindings.ORIGIN + '/api/webhooks/resend', { method: 'POST', body, headers })
				} as Parameters<typeof webhook>[0]);
			expect((await execute()).status).toBe(204);
			expect((await execute()).status).toBe(204);
			expect(await status()).toMatchObject({ suppressed: true });
			expect((await readQuizEmailRoom(db, env, job.runId, ids.teacher)).deliveries).toEqual([
				{ studentId: job.studentId, state }
			]);
			await db.delete(schema.students).where(eq(schema.students.id, job.studentId));
			expect(await quizEmailProof(db, ids.currentClass)).toEqual([]);
			expect(await db.select().from(schema.quizEmailSuppressions)).toEqual([]);
			expect(await db.select().from(schema.quizEmailDeliveries)).toEqual([]);
		}
	);
});

it('backfills the earliest legacy delivery exclusion in migration 0030', async () => {
	const oldClient = createClient({ url: ':memory:' });
	try {
		const migrations = readMigrationFiles({ migrationsFolder: './drizzle' });
		await oldClient.migrate(migrations.slice(0, 30).flatMap(({ sql }) => sql));
		const oldDb = createDatabase(oldClient);
		const oldIds = await seedFoundationFixtures(oldDb);
		await oldDb.insert(schema.quizEmailContacts).values([
			{ studentId: oldIds.oldStudent, classId: oldIds.oldClass, email: addresses[0], suppressedAt: 200 },
			{ studentId: oldIds.students[0], classId: oldIds.currentClass, email: addresses[1], suppressedAt: 300 }
		]);
		await oldDb.insert(schema.quizEmailConsents).values({
			id: crypto.randomUUID(),
			studentId: oldIds.oldStudent,
			email: addresses[0],
			version: 'quiz-email-v1',
			disclosure: 'Fictional consent',
			requestedAt: 1,
			expiresAt: 100,
			suppressedAt: 150
		});
		await oldClient.migrate(migrations[30].sql);
		expect(
			(await oldClient.execute('SELECT email, suppressed_at FROM quiz_email_suppression ORDER BY email')).rows
		).toMatchObject([
			{ email: addresses[0], suppressed_at: 150 },
			{ email: addresses[1], suppressed_at: 300 }
		]);
	} finally {
		oldClient.close();
	}
});
