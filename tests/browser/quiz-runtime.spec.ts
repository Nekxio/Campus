import { personalQuizCode } from './support/quiz-admission.js';
import { pathToFileURL } from 'node:url';
import { createClient } from '@libsql/client';
import { eq } from 'drizzle-orm';
import { createDatabase } from '../../src/lib/server/db/index.js';
import { quizDrafts, rubricLines } from '../../src/lib/server/db/schema.js';
import type { NativeQuizFixture } from '../../src/lib/server/db/testing/quiz-fixtures.js';
import type {
	QuizParticipantProjection,
	QuizSessionReceipt,
	QuizSessionReview
} from '../../src/lib/domain/quiz-session.js';
import { quizTeacherProjectionSchema } from '../../src/lib/domain/quiz-session.js';
import { test, expect } from './fixtures.js';
import { activate } from './support/auth.js';

type WireMessage = {
	type: 'state' | 'ack' | 'error';
	view?: QuizParticipantProjection;
	receipt?: QuizSessionReceipt;
	review?: QuizSessionReview;
	code?: string;
};

test('published quiz uses real HTTP, durable WebSocket ACKs, reconnect retries and one personal review', async ({
	app,
	page,
	context,
	request
}) => {
	const fixture = await app.call<NativeQuizFixture>('native-quiz');
	const client = createClient({ url: pathToFileURL(app.manifest.databasePath).href });
	const pendingQuiz = 'Quiz fictif · Passation à venir';
	try {
		const db = createDatabase(client);
		const [draft] = await db.select().from(quizDrafts).where(eq(quizDrafts.id, fixture.quizId));
		if (!draft.lineId) throw new Error('Expected the published quiz fixture to have a scoring line.');
		const [line] = await db.select().from(rubricLines).where(eq(rubricLines.id, draft.lineId));
		await db.insert(rubricLines).values({
			id: crypto.randomUUID(),
			assessmentId: line.assessmentId,
			groupId: line.groupId,
			label: pendingQuiz,
			maxPoints: 5,
			position: 1
		});
	} finally {
		client.close();
	}
	await activate(page, app);
	const teacherPath = `/api/teaching/quiz-rooms/${fixture.runId}`;
	const publicPath = `/api/quizzes/${fixture.contextId}/rooms/${fixture.runId}`;
	const opened = await context.request.post(`${app.origin}/api/teaching/quizzes/${fixture.quizId}/rooms`, {
		headers: { Origin: app.origin },
		data: {
			id: fixture.runId,
			quizId: fixture.quizId,
			expectedQuizRevision: fixture.quizRevision
		}
	});
	expect(opened.status()).toBe(200);
	const catalogue = await request.get(`${app.origin}/api/quizzes/${fixture.contextId}`);
	expect(catalogue.status()).toBe(200);
	expect(catalogue.headers()['cache-control']).toBe('private, no-store');
	expect(await catalogue.json()).toEqual([
		{
			id: fixture.quizId,
			title: fixture.content.title,
			lessonId: expect.any(String),
			durationSeconds: fixture.content.durationSeconds,
			status: 'lobby',
			runId: fixture.runId
		}
	]);
	const available = await context.request.get(app.origin + publicPath);
	expect(available.status()).toBe(200);
	expect(await available.json()).toEqual({
		id: fixture.runId,
		title: fixture.content.title,
		status: 'lobby',
		joined: false
	});
	const code = await personalQuizCode(context.request, app.origin, fixture.runId, fixture.roster[0].id);
	const prepared = await context.request.put(app.origin + publicPath, {
		headers: { Origin: app.origin },
		data: { code, fullscreenConfirmed: true }
	});
	expect(prepared.status()).toBe(200);
	const joined = await context.request.post(app.origin + publicPath, {
		headers: { Origin: app.origin },
		data: { code, fullscreenConfirmed: true }
	});
	expect(joined.status()).toBe(200);
	const cookie = (await context.cookies(app.origin + publicPath)).find((entry) => entry.name === 'coursely_quiz');
	expect(cookie?.httpOnly).toBe(true);
	expect(cookie?.path).toBe(publicPath);
	const question = fixture.content.questions[0];
	const result = await page.evaluate(
		async ({ teacherPath, publicPath, question, participantId }) => {
			const next = (socket: WebSocket, matches: (message: WireMessage) => boolean) =>
				new Promise<WireMessage>((resolve, reject) => {
					const cleanup = () => {
						clearTimeout(timeout);
						socket.removeEventListener('message', receive);
						socket.removeEventListener('error', failed);
					};
					const failed = () => {
						cleanup();
						reject(new Error('The real quiz WebSocket failed.'));
					};
					const receive = (event: MessageEvent<string>) => {
						const message: WireMessage = JSON.parse(event.data);
						if (message.type === 'error') {
							cleanup();
							reject(new Error(`The real quiz rejected a command: ${message.code}`));
							return;
						}
						if (!matches(message)) return;
						cleanup();
						resolve(message);
					};
					const timeout = setTimeout(() => {
						cleanup();
						reject(new Error('The real quiz did not acknowledge the command.'));
					}, 10000);
					socket.addEventListener('message', receive);
					socket.addEventListener('error', failed);
				});
			const post = async (path: string, data: unknown) => {
				const response = await fetch(path, {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify(data)
				});
				if (!response.ok) throw new Error(`The real quiz HTTP command failed: ${response.status}`);
				return response.json();
			};
			const connect = async () => {
				const socket = new WebSocket(new URL(publicPath, location.href).href.replace(/^http/, 'ws'));
				const initial = await next(socket, (message) => message.type === 'state');
				return { socket, initial };
			};
			const send = <T extends { requestId: string; type: string }>(socket: WebSocket, command: T) => {
				const response = next(
					socket,
					(message) => message.type === 'ack' && message.receipt?.requestId === command.requestId
				);
				socket.send(JSON.stringify(command));
				return response;
			};
			const disconnect = (socket: WebSocket) =>
				new Promise<void>((resolve) => {
					socket.addEventListener('close', () => resolve(), { once: true });
					socket.close();
				});
			let connection = await connect();
			const lobby = connection.initial;
			const room = await (await fetch(teacherPath)).json();
			const start = {
				type: 'start',
				requestId: crypto.randomUUID(),
				review: { revision: room.view.rosterRevision, participantIds: [participantId] }
			};
			await disconnect(connection.socket);
			connection = await connect();
			await send(connection.socket, { type: 'report_incident', requestId: crypto.randomUUID(), incident: 'focus' });
			const afterReconnect = await (await fetch(teacherPath)).json();
			if (
				afterReconnect.view.revision <= room.view.revision ||
				afterReconnect.view.rosterRevision !== start.review.revision
			)
				throw new Error('Lobby transport changed the reviewed roster.');
			const runningMessage = next(connection.socket, (message) => message.view?.status === 'running');
			await post(teacherPath, start);
			const running = await runningMessage;
			const rejectedStart = await fetch(teacherPath, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ ...start, requestId: crypto.randomUUID() })
			});
			const refused = { status: rejectedStart.status, body: await rejectedStart.json() };
			const save = {
				type: 'save_answers',
				requestId: crypto.randomUUID(),
				version: 1,
				answers: [{ questionId: question.id, optionIds: question.correctOptionIds }]
			};
			const acknowledged = await send(connection.socket, save);
			await disconnect(connection.socket);
			connection = await connect();
			const restored = connection.initial;
			const retried = await send(connection.socket, save);
			const submitted = await send(connection.socket, {
				type: 'submit',
				requestId: crypto.randomUUID(),
				answerVersion: 1
			});
			const closedMessage = next(connection.socket, (message) => message.view?.status === 'closed');
			const lastView = (await (await fetch(teacherPath)).json()).view;
			const closedHttp = await post(teacherPath, {
				type: 'close',
				requestId: crypto.randomUUID(),
				review: {
					revision: lastView.revision,
					decisions: lastView.participants
						.filter((p: { startedAt: number | null }) => p.startedAt === null)
						.map((p: { id: string }) => ({ participantId: p.id, decision: 'absence' }))
				}
			});
			const closed = await closedMessage;
			const reviewCommand = { type: 'consume_review', requestId: crypto.randomUUID() };
			const review = await send(connection.socket, reviewCommand);
			const reviewRetry = await send(connection.socket, reviewCommand);
			await disconnect(connection.socket);
			connection = await connect();
			const afterReviewReconnect = connection.initial;
			await disconnect(connection.socket);
			return {
				lobby,
				running,
				refused,
				acknowledged,
				restored,
				retried,
				submitted,
				closed,
				closedHttp,
				review,
				reviewRetry,
				afterReviewReconnect
			};
		},
		{ teacherPath, publicPath, question, participantId: fixture.roster[0].id }
	);
	expect(result.lobby.view?.questions).toEqual([]);
	expect(result.running.view?.questions).toHaveLength(3);
	expect(result.refused.status).toBe(409);
	expect(typeof result.refused.body.message).toBe('string');
	expect(result.acknowledged.receipt?.answerVersion).toBe(1);
	expect(result.restored.view?.participant.answers).toEqual([
		{ questionId: question.id, optionIds: question.correctOptionIds }
	]);
	expect(result.retried.receipt).toEqual(result.acknowledged.receipt);
	expect(result.submitted.view?.participant.status).toBe('submitted');
	expect(
		JSON.stringify([
			result.lobby,
			result.running,
			result.acknowledged,
			result.restored,
			result.submitted,
			result.closed
		])
	).not.toMatch(/correctOptionIds|credentialHash/);
	expect(result.closed.view?.participant.points).toBeNull();
	expect(result.closed.view?.participant.answers).toEqual([]);
	expect(result.closedHttp.grades).toEqual({ reported: fixture.roster.length, conflicts: [] });
	expect(result.review.review).toMatchObject({ points: 1, maxPoints: 3 });
	expect(result.reviewRetry.review).toBeUndefined();
	expect(result.afterReviewReconnect.view?.reviewAvailable).toBe(false);
	const teacherResponse = await context.request.get(app.origin + teacherPath);
	expect(teacherResponse.status()).toBe(200);
	const teacher = quizTeacherProjectionSchema.parse((await teacherResponse.json()).view);
	expect(teacher.status).toBe('closed');
	expect(teacher.participants.find((entry) => entry.id === fixture.roster[0].id)).toMatchObject({
		status: 'submitted',
		answeredCount: 1,
		points: 1
	});
	expect(teacher.participants.filter((entry) => entry.status === 'absent')).toHaveLength(fixture.roster.length - 1);
	for (const [index, points] of [1, 0].entries()) {
		const query = new URLSearchParams({
			module: fixture.moduleId,
			contexte: fixture.contextId,
			etudiant: fixture.roster[index].id
		});
		await page.goto(`${app.origin}/enseignant/notation?${query}`);
		const summary = page.locator('#selected-student-summary');
		await expect(summary.getByRole('heading', { name: fixture.roster[index].name, exact: true })).toBeVisible();
		await expect(summary.getByRole('region', { name: 'Résultats du module' })).toContainText('En attente');
		const assessments = summary.getByRole('region', { name: 'Évaluations' });
		const quizSection = assessments.getByRole('heading', { name: 'Quiz fictifs', exact: true }).locator('..');
		await expect(quizSection).toContainText('En attente');
		const score = assessments.getByRole('listitem').filter({ hasText: fixture.content.title });
		await expect(score).toContainText(`${points} / 3`);
		await expect(assessments.getByText(pendingQuiz, { exact: true })).toHaveCount(0);
	}
});
