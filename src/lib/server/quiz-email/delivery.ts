import { error, isHttpError } from '@sveltejs/kit';
import { and, count, eq, gt, isNotNull, isNull, or } from 'drizzle-orm';
import { z } from 'zod';
import { formatQuizAccessCode } from '../../domain/quiz-admission.js';
import type { QuizEmailInvitationSelection } from '../../domain/quiz-email.js';
import { rosterHomonymNames, rosterNameKey } from '../../domain/roster-import.js';
import { createDatabase, createTursoClient, type Database } from '../db/index.js';
import { publicModuleLinks, quizEmailDeliveries as deliveries } from '../db/schema.js';
import { quizRoomTransport } from '../quizzes/transport.js';
import { requireQuizRunWithContext } from '../teaching/quiz-rooms.js';
import { getPendingRoomErasureIds } from '../teaching/student-erasure.js';
import { readQuizEmailStatuses } from './consent.js';
import {
	emailEnabled,
	emailHash,
	quizEmailPayload,
	sendQuizEmail,
	withdrawalToken,
	type EmailBindings
} from './provider.js';

export const quizEmailJob = z.strictObject({ runId: z.uuid(), studentId: z.uuid() });
type Job = z.infer<typeof quizEmailJob>;
export type QuizEmailQueueBindings = EmailBindings & {
	QUIZ_EMAIL_QUEUE?: Queue<Job>;
	TURSO_DATABASE_URL?: string;
	TURSO_AUTH_TOKEN?: string;
};

const roomRecipients = async (db: Database, runId: string, teacherId?: string) => {
	const { run, classId } = await requireQuizRunWithContext(db, runId, teacherId);
	const room = quizRoomTransport(runId);
	const view = await room.rpc({ method: 'teacherState' });
	const excluded = view.status === 'lobby' ? new Set(await getPendingRoomErasureIds(db, run.contextId, run.id)) : null;
	const people = excluded ? view.participants.filter(({ id }) => !excluded.has(id)) : [];
	return { people, view, room, classId, contextId: run.contextId };
};

const activeFor = 3 * 60 * 1000;
const roomDeliveries = (db: Pick<Database, 'select'>, runId: string) =>
	db
		.select({
			studentId: deliveries.studentId,
			consentId: deliveries.consentId,
			state: deliveries.state,
			createdAt: deliveries.createdAt
		})
		.from(deliveries)
		.where(eq(deliveries.runId, runId));

export const readQuizEmailRoom = async (
	db: Database,
	env: QuizEmailQueueBindings,
	runId: string,
	teacherId: string
) => {
	if (!(emailEnabled(env) && env.QUIZ_EMAIL_QUEUE)) return { enabled: false, participants: [], deliveries: [] };
	const { classId, people, view } = await roomRecipients(db, runId, teacherId);
	const statuses = people.length ? await readQuizEmailStatuses(db, classId) : {};
	const sent = view.status === 'lobby' ? await roomDeliveries(db, runId) : [];
	const recent = await db
		.select({ state: deliveries.state, count: count() })
		.from(deliveries)
		.where(and(gt(deliveries.createdAt, Date.now() - 30 * 86400000), isNotNull(deliveries.providerId)))
		.groupBy(deliveries.state);
	const total = recent.reduce((sum, group) => sum + group.count, 0);
	const bounceRate = (recent.find(({ state }) => state === 'bounced')?.count ?? 0) / Math.max(1, total);
	const alert = bounceRate >= 0.02 || recent.some(({ state }) => state === 'complained');
	const homonyms = rosterHomonymNames(people.map(({ name }) => name));
	return {
		enabled: true,
		alert,
		participants: people.flatMap(({ id, name, status }) => {
			const contact = statuses[id];
			if (!contact?.consentId) return [];
			const { email, suppressed, consentId } = contact;
			return [
				{
					id,
					name,
					homonym: homonyms.has(rosterNameKey(name)),
					email,
					suppressed,
					consentId,
					joined: status !== 'not_joined'
				}
			];
		}),
		deliveries: sent.map(({ studentId, state, createdAt }) => ({
			studentId,
			state: state === 'pending' && createdAt + activeFor <= Date.now() ? 'failed' : state
		}))
	};
};

export const queueQuizEmails = async (
	db: Database,
	env: QuizEmailQueueBindings,
	runId: string,
	teacherId: string,
	selected: QuizEmailInvitationSelection[]
) => {
	if (!emailEnabled(env) || !env.QUIZ_EMAIL_QUEUE) error(503, 'Les envois par e-mail sont désactivés.');
	const { classId, people, view } = await roomRecipients(db, runId, teacherId);
	if (view.status !== 'lobby') error(409, 'L’épreuve a déjà commencé.');
	const available = new Set(people.filter(({ status }) => status === 'not_joined').map(({ id }) => id));
	const now = Date.now();
	const pending = await db.transaction(async (tx) => {
		const statuses = await readQuizEmailStatuses(tx, classId, now);
		const history = new Map((await roomDeliveries(tx, runId)).map((entry) => [entry.studentId, entry]));
		const entries: (typeof deliveries.$inferInsert)[] = [];
		const jobs: Job[] = [];
		for (const { studentId, consentId } of selected) {
			const previous = history.get(studentId);
			if (previous && (previous.state !== 'pending' || previous.createdAt + activeFor <= now)) continue;
			const current = statuses[studentId];
			if (
				!available.has(studentId) ||
				current?.consentId !== consentId ||
				current.suppressed ||
				(previous && previous.consentId !== consentId)
			)
				error(409, 'Les participants ou leurs accords ont changé. Vérifiez la liste avant de renvoyer.');
			if (!previous) {
				entries.push({ runId, studentId, consentId, state: 'pending', createdAt: now });
			}
			jobs.push({ runId, studentId });
		}
		if (entries.length) await tx.insert(deliveries).values(entries);
		return jobs;
	});
	try {
		for (let index = 0; index < pending.length; index += 100) {
			await env.QUIZ_EMAIL_QUEUE.sendBatch(pending.slice(index, index + 100).map((body) => ({ body })));
		}
	} catch {
		// A repeated click re-publishes the same jobs and provider idempotency keys.
		error(503, 'La file d’envoi est indisponible. Réessayez avec les mêmes destinataires.');
	}
	return readQuizEmailRoom(db, env, runId, teacherId);
};

const deliveryWhere = ({ runId, studentId }: Job) =>
	and(eq(deliveries.runId, runId), eq(deliveries.studentId, studentId));
const finish = (db: Database, job: Job, state: 'accepted' | 'failed' | 'quota', providerId?: string) =>
	db
		.update(deliveries)
		.set({ state, providerId })
		.where(and(deliveryWhere(job), eq(deliveries.state, 'pending')));

export const deliverQuizEmail = async (
	db: Database,
	env: QuizEmailQueueBindings,
	job: Job
): Promise<number | undefined> => {
	const [entry] = await db.select().from(deliveries).where(deliveryWhere(job));
	if (entry?.state !== 'pending') return;
	if (!emailEnabled(env) || !env.ORIGIN || entry.createdAt + activeFor <= Date.now()) {
		await finish(db, job, 'failed');
		return;
	}
	const state = await roomRecipients(db, job.runId).catch((cause) => {
		if (isHttpError(cause, 404) || isHttpError(cause, 409)) return null;
		throw cause;
	});
	if (!state?.people.some(({ id, status }) => id === job.studentId && status === 'not_joined')) {
		await finish(db, job, 'failed');
		return;
	}
	const person = (await readQuizEmailStatuses(db, state.classId, Date.now(), job.studentId))[job.studentId];
	if (person?.consentId !== entry.consentId || person.status !== 'confirmed' || person.suppressed) {
		await finish(db, job, 'failed');
		return;
	}
	const others = state.view.participants.filter(({ id }) => id !== job.studentId).map(({ id }) => id);
	const [admission] = await state.room.rpc({ method: 'admissionCodes', exclude: others }).catch((cause) => {
		if (isHttpError(cause, 409)) return [];
		throw cause;
	});
	if (!admission) {
		await finish(db, job, 'failed');
		return;
	}
	const [publication] = await db
		.select({ id: publicModuleLinks.id })
		.from(publicModuleLinks)
		.where(eq(publicModuleLinks.contextId, state.contextId));
	const link = new URL(
		`/modules/${publication?.id ?? state.contextId}/quiz/${job.runId}#code=${admission.code}`,
		env.ORIGIN
	);
	const optOut = new URL(
		'/notifications/unsubscribe#' +
			entry.consentId +
			'.' +
			(await withdrawalToken(env.QUIZ_EMAIL_UNSUBSCRIBE_SECRET!, entry.consentId)),
		env.ORIGIN
	);
	const payload = quizEmailPayload(env, person.email, {
		QUIZ_LINK: link.href,
		QUIZ_CODE: formatQuizAccessCode(admission.code),
		CAMPUS_WITHDRAWAL_LINK: optOut.href
	});
	const payloadHash = await emailHash(payload);
	const authorized = await db.transaction(async (tx) => {
		const current = (await readQuizEmailStatuses(tx, state.classId, Date.now(), job.studentId))[job.studentId];
		if (
			current?.consentId !== entry.consentId ||
			current.email !== person.email ||
			current.status !== 'confirmed' ||
			current.suppressed
		)
			return false;
		const claimed = await tx
			.update(deliveries)
			.set({ payloadHash })
			.where(
				and(
					deliveryWhere(job),
					eq(deliveries.state, 'pending'),
					or(isNull(deliveries.payloadHash), eq(deliveries.payloadHash, payloadHash))
				)
			)
			.returning({ id: deliveries.studentId });
		return claimed.length === 1;
	});
	if (!authorized || (await state.room.rpc({ method: 'teacherState' })).status !== 'lobby') {
		await finish(db, job, 'failed');
		return;
	}
	const result = await sendQuizEmail(env, `quiz-email/${job.runId}/${job.studentId}`, payload);
	if (result.state === 'retry') return result.delay;
	await finish(db, job, result.state, result.state === 'accepted' ? result.id : undefined);
	return undefined;
};

export const processQuizEmailQueue = async (batch: MessageBatch<unknown>, env: QuizEmailQueueBindings) => {
	if (!env.TURSO_DATABASE_URL || !env.TURSO_AUTH_TOKEN) throw new Error('Quiz email database unavailable.');
	const client = createTursoClient(env.TURSO_DATABASE_URL, env.TURSO_AUTH_TOKEN);
	try {
		const db = createDatabase(client);
		for (const message of batch.messages) {
			const job = quizEmailJob.safeParse(message.body);
			if (!job.success) {
				message.ack();
				continue;
			}
			try {
				const delay = await deliverQuizEmail(db, env, job.data);
				if (delay && message.attempts < 4) message.retry({ delaySeconds: delay });
				else {
					if (delay) await finish(db, job.data, 'failed');
					message.ack();
				}
			} catch {
				message.retry({ delaySeconds: 5 });
			}
			await new Promise((resolve) => setTimeout(resolve, 125));
		}
	} finally {
		client.close();
	}
};
