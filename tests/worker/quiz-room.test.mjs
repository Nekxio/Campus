import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createClient } from '@libsql/client';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { tsImport } from 'tsx/esm/api';

const require = createRequire(import.meta.url);
const wrangler = createRequire(require.resolve('wrangler/package.json'));
const { Miniflare, convertV4MiniflareOptions } = wrangler('miniflare');
const { build } = wrangler('esbuild');
const sessionId = crypto.randomUUID();
const participantId = crypto.randomUUID();
const questionId = crypto.randomUUID();
const correctOptionId = crypto.randomUUID();
const incorrectOptionId = crypto.randomUUID();
const actor = {
	kind: 'participant',
	participantId,
	credentialHash: 'a'.repeat(64),
	connectionId: crypto.randomUUID()
};
const teacher = { kind: 'teacher' };
const input = {
	id: sessionId,
	shuffleSeed: 'fictional-shuffle-seed',
	createdAt: Date.now(),
	roster: [{ id: participantId, name: 'Fictional Student' }],
	content: {
		version: 1,
		title: 'Control flow',
		durationSeconds: 60,
		questions: [
			{
				id: questionId,
				type: 'single',
				prompt: 'What does this code print?',
				code: 'console.log(1 + 1);',
				codeLanguage: 'typescript',
				options: [
					{ id: correctOptionId, text: '2' },
					{ id: incorrectOptionId, text: '11' }
				],
				correctOptionIds: [correctOptionId]
			}
		]
	}
};

const createRoomRuntime = async (persistDirectory) => {
	const bundled = await build({
		stdin: {
			contents: `
import { QuizRoom as BaseRoom } from './src/lib/server/quizzes/room.ts';
import { WorkerEntrypoint } from 'cloudflare:workers';
export class QuizRoom extends BaseRoom {
	cost = { keysRead: 0, participantsSerialized: 0, bytesSerialized: 0 };
	observeRoomStorage = (operation, key, bytes) => {
		if (operation === 'read') this.cost.keysRead++;
		else {
			this.cost.bytesSerialized += bytes;
			if (key.startsWith('quiz-participant:')) this.cost.participantsSerialized++;
		}
	};
	async costForTest(reset) {
		if (reset) this.cost = { keysRead: 0, participantsSerialized: 0, bytesSerialized: 0 };
		return this.cost;
	}
	async restoreV1ForTest(values) {
		for (const [key, value] of Object.entries(values)) this.ctx.storage.kv.put(key, JSON.stringify(value));
		await this.ctx.storage.sync();
	}
	async socketsForTest() { return this.ctx.getWebSockets().map(s => ({ready:s.readyState, connectionId:s.deserializeAttachment()?.actor.connectionId})); }
	async storageForTest() { return Object.fromEntries(this.ctx.storage.kv.list()); }
}
export class QuizAuthorization extends WorkerEntrypoint {
	async canReadTeacher(identity) {
		return identity.teacherId === 'fictional-teacher' && identity.sessionId === 'fictional-session' && identity.runId === '${sessionId}';
	}
}
export default {
	async fetch(request, env) {
		const url = new URL(request.url);
		const room = env.QUIZ_ROOMS.getByName(url.searchParams.get('id') ?? '${sessionId}');
		const action = url.pathname.slice(1);
		if (action === 'socket') return room.fetch(request);
		if (action === 'sockets-for-test') return Response.json(await room.socketsForTest());
		if (action === 'storage-for-test') return Response.json(await room.storageForTest());
		try {
			const body = await request.json();
			if (action === 'cost-for-test') return Response.json(await room.costForTest(body.reset));
			if (action === 'restore-v1-for-test') { await room.restoreV1ForTest(body); return Response.json(null); }
			if (action === 'rpc') return Response.json(await room.rpc(body));
			if (action === 'initialize') return Response.json(await room.initialize(body));
			if (action === 'command') return Response.json(await room.command(body.actor, body.command));
			if (action === 'participant') return Response.json(await room.participantState(body));
			if (action === 'teacher') return Response.json(await room.teacherState());
			if (action === 'retake') return Response.json(await room.createRetake(body));
			if (action === 'purge') { await room.purge(); return Response.json({ purged: true }); }
			return new Response(null, { status: 404 });
		} catch (cause) {
			return Response.json({ message: cause.message }, { status: 422 });
		}
	}
};`,
			resolveDir: process.cwd()
		},
		bundle: true,
		write: false,
		format: 'esm',
		platform: 'browser',
		external: ['cloudflare:workers', 'node:async_hooks']
	});
	return new Miniflare({
		...convertV4MiniflareOptions({
			name: 'quiz-room-test',
			modules: true,
			compatibilityDate: '2026-10-11',
			compatibilityFlags: ['nodejs_compat'],
			cf: false,
			script: bundled.outputFiles[0].text,
			durableObjects: { QUIZ_ROOMS: { className: 'QuizRoom', useSQLite: true } },
			outboundService: () => {
				throw new Error('Quiz runtime must not contact an external service.');
			}
		}),
		resourcePersistencePath: persistDirectory
	});
};

const callRoom = async (runtime, action, body) => {
	const response = await runtime.dispatchFetch(`http://localhost/${action}`, {
		method: 'POST',
		body: JSON.stringify(body)
	});
	assert.equal(response.status, 200, await response.clone().text());
	return response.json();
};

const issue = (runtime, issuingActor, command) =>
	callRoom(runtime, 'command', {
		actor: issuingActor,
		command: { requestId: crypto.randomUUID(), ...command }
	});

const nextMessage = (socket, matches = () => true) =>
	new Promise((resolve, reject) => {
		const timeout = setTimeout(() => {
			socket.removeEventListener('message', listener);
			reject(new Error('Timed out waiting for a quiz WebSocket message.'));
		}, 5000);
		const listener = (event) => {
			const message = JSON.parse(event.data);
			if (!matches(message)) return;
			clearTimeout(timeout);
			socket.removeEventListener('message', listener);
			resolve(message);
		};
		socket.addEventListener('message', listener);
	});

const openSocket = async (runtime, issuingActor) => {
	const response = await runtime.dispatchFetch('http://localhost/socket', {
		headers: {
			Upgrade: 'websocket',
			'x-campus-quiz-actor': JSON.stringify(issuingActor),
			...(issuingActor.kind === 'teacher'
				? {
						'x-campus-quiz-teacher': JSON.stringify({
							teacherId: 'fictional-teacher',
							sessionId: 'fictional-session'
						})
					}
				: {}),
			'x-campus-quiz-issued-at': String(Date.now()),
			'x-campus-quiz-expires-at': String(Date.now() + 60_000)
		}
	});
	assert.equal(response.status, 101);
	const socket = response.webSocket;
	assert.ok(socket);
	const message = nextMessage(socket);
	socket.accept();
	const initial = await message;
	assert.equal(initial.type, 'state');
	assert.doesNotMatch(JSON.stringify(initial), /correctOptionIds|credentialHash/);
	return socket;
};

test('warm answer ACK and teacher broadcast persist one participant at every supported cohort size', async (t) => {
	const samples = [];
	for (const size of [1, 25, 40, 200]) {
		const directory = await mkdtemp(join(tmpdir(), 'campus-quiz-cost-'));
		const runtime = await createRoomRuntime(directory);
		try {
			const roster = [
				...input.roster,
				...Array.from({ length: size - 1 }, (_, index) => ({
					id: crypto.randomUUID(),
					name: `Fictional peer ${index}`
				}))
			];
			await callRoom(runtime, 'initialize', { ...input, roster });
			await issue(runtime, actor, { type: 'join' });
			await issue(runtime, teacher, { type: 'start' });
			const studentSocket = await openSocket(runtime, actor);
			const teacherSocket = await openSocket(runtime, teacher);
			await callRoom(runtime, 'cost-for-test', { reset: true });
			const observed = nextMessage(teacherSocket, (message) => message.view.participants[0].answeredCount === 1);
			const ack = nextMessage(studentSocket, (message) => message.type === 'ack');
			const startedAt = performance.now();
			studentSocket.send(
				JSON.stringify({
					type: 'save_answers',
					requestId: crypto.randomUUID(),
					version: 1,
					answers: [{ questionId, optionIds: [correctOptionId] }]
				})
			);
			assert.equal((await ack).receipt.answerVersion, 1);
			const ackMs = performance.now() - startedAt;
			const notification = await observed;
			assert.equal(notification.view.participants.length, size);
			assert.doesNotMatch(JSON.stringify(notification), /correctOptionIds|credentialHash|"answers"/);
			const cost = await callRoom(runtime, 'cost-for-test', {});
			t.diagnostic(JSON.stringify({ size, ...cost, ackMs: Number(ackMs.toFixed(2)) }));
			samples.push(cost);
			studentSocket.close();
			teacherSocket.close();
		} finally {
			await runtime.dispose();
		}
	}
	for (const cost of samples) {
		assert.equal(cost.keysRead, 0);
		assert.equal(cost.participantsSerialized, 1);
		assert.ok(cost.bytesSerialized > 0 && cost.bytesSerialized < 20_000);
	}
});

test('a cold room reads original v1 JSON and keeps its absolute deadline on the next answer', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'campus-quiz-v1-'));
	let runtime = await createRoomRuntime(directory);
	const startedAt = Date.now();
	const deadlineAt = startedAt + 60_000;
	const answers = [{ questionId, optionIds: [correctOptionId] }];
	try {
		await callRoom(runtime, 'restore-v1-for-test', {
			'quiz-session': {
				storageVersion: 1,
				participantIds: [participantId],
				excludedParticipantIds: [],
				state: {
					version: 1,
					id: sessionId,
					sourceSessionId: null,
					status: 'running',
					revision: 3,
					createdAt: startedAt,
					startedAt,
					updatedAt: startedAt,
					closedAt: null,
					revokedCredentialHashes: [],
					receipts: []
				}
			},
			'quiz-content': input.content,
			[`quiz-participant:${participantId}`]: {
				id: participantId,
				name: input.roster[0].name,
				status: 'active',
				credentialHash: actor.credentialHash,
				connectionId: actor.connectionId,
				connected: false,
				startedAt,
				deadlineAt,
				extraSeconds: 0,
				submittedAt: null,
				answerVersion: 1,
				answers,
				lastAnswerReceipt: null,
				lastSubmissionReceipt: null,
				points: null,
				questionOrder: [questionId],
				optionOrder: { [questionId]: [incorrectOptionId, correctOptionId] },
				incidents: { focus: 0, fullscreen: 0 },
				review: null
			}
		});
		await runtime.dispose();
		runtime = await createRoomRuntime(directory);
		const legacy = await callRoom(runtime, 'participant', actor);
		assert.equal(legacy.revision, 3);
		assert.equal(legacy.participant.deadlineAt, deadlineAt);
		assert.deepEqual(legacy.participant.answers, answers);
		assert.deepEqual(
			legacy.questions[0].options.map(({ id }) => id),
			[incorrectOptionId, correctOptionId]
		);
		const updated = await issue(runtime, actor, {
			type: 'save_answers',
			version: 2,
			answers: [{ questionId, optionIds: [incorrectOptionId] }]
		});
		assert.equal(updated.receipt.answerVersion, 2);
		assert.equal(updated.view.participant.deadlineAt, deadlineAt);
	} finally {
		await runtime.dispose();
	}
});

test('a delegated command checks the current answers and replays its durable receipt after restarting', async () => {
	const persist = await mkdtemp(join(tmpdir(), 'campus-delegated-quiz-room-'));
	let runtime = await createRoomRuntime(persist);
	const owner = 'b'.repeat(64);
	const command = { type: 'close', requestId: crypto.randomUUID() };
	const call = (value) => callRoom(runtime, 'rpc', value);
	const close = (expectedRevision, executeBefore) =>
		call({ method: 'command', actor: teacher, command, delegated: { owner, expectedRevision, executeBefore } });
	try {
		await callRoom(runtime, 'initialize', { ...input, createdAt: Date.now() });
		await issue(runtime, actor, { type: 'join' });
		const reviewed = await call({ method: 'teacherState' });
		await issue(runtime, teacher, {
			type: 'start',
			review: { revision: reviewed.value.rosterRevision, participantIds: [participantId] }
		});
		const before = await call({ method: 'teacherState' });
		assert.equal(before.value.status, 'running');
		await issue(runtime, actor, {
			type: 'save_answers',
			version: 1,
			answers: [{ questionId, optionIds: [correctOptionId] }]
		});
		const lease = Date.now() + 60_000;
		assert.equal((await close(before.value.revision, lease)).error.code, 'version_conflict');
		const updated = await call({ method: 'teacherState' });
		assert.equal(updated.value.participants[0].answerVersion, 1);
		assert.equal((await close(updated.value.revision, Date.now() - 1)).error.code, 'version_conflict');
		const committed = await close(updated.value.revision, lease);
		assert.equal(committed.value.view.participants[0].points, 1);
		assert.equal(committed.value.view.status, 'closed');
		await runtime.dispose();
		runtime = await createRoomRuntime(persist);

		assert.deepEqual((await close(before.value.revision, Date.now() - 1)).value.receipt, committed.value.receipt);
		assert.deepEqual((await call({ method: 'replayTeacherCommand', command, owner })).value, committed.value.receipt);
		assert.equal(
			(await call({ method: 'replayTeacherCommand', command, owner: 'c'.repeat(64) })).error.code,
			'request_conflict'
		);
	} finally {
		await runtime.dispose();
	}
});

test('quiz RPC preserves safe business error codes across the Worker boundary', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'campus-quiz-rpc-'));
	const runtime = await createRoomRuntime(directory);
	try {
		assert.deepEqual(await callRoom(runtime, 'rpc', { method: 'teacherState' }), {
			ok: false,
			error: {
				kind: 'room',
				code: 'quiz_room_not_initialized',
				message: 'quiz_room_not_initialized'
			}
		});
		const invalid = await callRoom(runtime, 'rpc', { method: 'teacherState', privateState: true });
		assert.equal(invalid.ok, false);
		assert.equal(invalid.error.kind, 'invalid_input');
		assert.equal(invalid.error.code, 'invalid_input');
		const initialized = await callRoom(runtime, 'rpc', { method: 'initialize', input });
		assert.equal(initialized.ok, true);
		assert.equal(initialized.method, 'initialize');
		assert.equal(initialized.value.status, 'lobby');
		const started = await callRoom(runtime, 'rpc', {
			method: 'command',
			actor: teacher,
			command: { type: 'start', requestId: crypto.randomUUID() }
		});
		assert.equal(started.ok, true);
		assert.equal(started.value.view.status, 'running');
		const rejected = await callRoom(runtime, 'rpc', {
			method: 'command',
			actor: teacher,
			command: { type: 'start', requestId: crypto.randomUUID() }
		});
		assert.equal(rejected.ok, false);
		assert.equal(rejected.error.kind, 'domain');
		assert.equal(rejected.error.code, 'invalid_state');
		assert.equal(typeof rejected.error.message, 'string');
		assert.deepEqual(Object.keys(rejected.error).sort(), ['code', 'kind', 'message']);
	} finally {
		await runtime.dispose();
	}
});

test('HTTP admission and a rejected handshake never advertise a connected student', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'campus-quiz-presence-'));
	const runtime = await createRoomRuntime(directory);
	try {
		await callRoom(runtime, 'initialize', input);
		await issue(runtime, actor, { type: 'join' });
		assert.equal((await callRoom(runtime, 'teacher', {})).participants[0].connected, false);
		const refused = await runtime.dispatchFetch('http://localhost/socket', {
			headers: {
				Upgrade: 'websocket',
				'x-campus-quiz-actor': JSON.stringify(actor),
				'x-campus-quiz-issued-at': String(Date.now()),
				'x-campus-quiz-expires-at': String(Date.now() - 1000)
			}
		});
		assert.equal(refused.status, 403);
		assert.equal((await callRoom(runtime, 'teacher', {})).participants[0].connected, false);
		const socket = await openSocket(runtime, { ...actor, connectionId: crypto.randomUUID() });
		assert.equal((await callRoom(runtime, 'teacher', {})).participants[0].connected, true);
		socket.close();
	} finally {
		await runtime.dispose();
	}
});

test('simultaneous reconnects accept atomically and leave only the newest student transport active', async () => {
	const runtime = await createRoomRuntime(await mkdtemp(join(tmpdir(), 'campus-quiz-concurrent-')));
	try {
		await callRoom(runtime, 'initialize', input);
		await issue(runtime, actor, { type: 'join' });
		await issue(runtime, teacher, { type: 'start' });
		const actors = Array.from({ length: 6 }, () => ({ ...actor, connectionId: crypto.randomUUID() }));
		const sockets = await Promise.all(actors.map((candidate) => openSocket(runtime, candidate)));
		// Miniflare's upgraded clients can retain OPEN after a server-side close before accept.
		// Inspect the actual Durable Object transports, not the client shim's readyState.
		const registered = await (await runtime.dispatchFetch('http://localhost/sockets-for-test')).json();
		const activeServer = registered.filter((socket) => socket.ready === 1);
		assert.equal(activeServer.length, 1);
		const active = [sockets[actors.findIndex((candidate) => candidate.connectionId === activeServer[0].connectionId)]];
		assert.equal((await callRoom(runtime, 'teacher', {})).participants[0].connected, true);
		const ack = nextMessage(active[0], (message) => message.type === 'ack');
		active[0].send(
			JSON.stringify({
				type: 'save_answers',
				requestId: crypto.randomUUID(),
				version: 1,
				answers: [{ questionId, optionIds: [correctOptionId] }]
			})
		);
		assert.equal((await ack).view.participant.answerVersion, 1);
		active[0].close();
	} finally {
		await runtime.dispose();
	}
});

test('hibernating quiz sockets answer heartbeat without changing answers or session revision', async () => {
	const runtime = await createRoomRuntime(await mkdtemp(join(tmpdir(), 'campus-quiz-heartbeat-')));
	try {
		await callRoom(runtime, 'initialize', input);
		await issue(runtime, actor, { type: 'join' });
		const socket = await openSocket(runtime, actor);
		const before = await callRoom(runtime, 'teacher', {});
		const pong = new Promise((resolve, reject) => {
			const timer = setTimeout(() => reject(new Error('Heartbeat response missing')), 5000);
			socket.addEventListener(
				'message',
				(event) => {
					clearTimeout(timer);
					resolve(event.data);
				},
				{ once: true }
			);
		});
		socket.send('ping');
		assert.equal(await pong, 'pong');
		const after = await callRoom(runtime, 'teacher', {});
		assert.equal(after.revision, before.revision);
		assert.equal(after.participants[0].answerVersion, 0);
		socket.close();
	} finally {
		await runtime.dispose();
	}
});

test('room accepts a valid ahead-clock lease without exceeding its receiver-clock bound', async () => {
	const runtime = await createRoomRuntime(await mkdtemp(join(tmpdir(), 'campus-quiz-clock-')));
	try {
		await callRoom(runtime, 'initialize', input);
		await issue(runtime, actor, { type: 'join' });
		// This is a deterministic synthetic skew, not evidence of deployed clock skew.
		const gatewayNow = Date.now() + 60_000;
		const refused = await runtime.dispatchFetch('http://localhost/socket', {
			headers: {
				Upgrade: 'websocket',
				'x-campus-quiz-actor': JSON.stringify(actor),
				'x-campus-quiz-issued-at': String(gatewayNow),
				'x-campus-quiz-expires-at': String(gatewayNow + 8 * 3600000)
			}
		});
		assert.equal(refused.status, 101);
		refused.webSocket.accept();
		refused.webSocket.close();
	} finally {
		await runtime.dispose();
	}
});

test('quiz answers and final submissions survive runtime restarts and identical retries', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'campus-quiz-room-'));
	let runtime = await createRoomRuntime(directory);
	const saveCommand = {
		type: 'save_answers',
		requestId: crypto.randomUUID(),
		version: 1,
		answers: [{ questionId, optionIds: [correctOptionId] }]
	};
	try {
		await callRoom(runtime, 'initialize', input);
		await issue(runtime, actor, { type: 'join' });
		await issue(runtime, teacher, { type: 'start' });
		const socket = await openSocket(runtime, actor);
		await runtime.unsafeEvictDurableObject('quiz-room-test', 'QuizRoom', {
			name: sessionId,
			webSockets: 'hibernate'
		});
		const acknowledgement = nextMessage(socket, (message) => message.type === 'ack');
		socket.send(JSON.stringify(saveCommand));
		const saved = await acknowledgement;
		assert.equal(saved.receipt.answerVersion, 1);
		assert.doesNotMatch(JSON.stringify(saved.view), /correctOptionIds|credentialHash/);
		await runtime.dispose();
		runtime = await createRoomRuntime(directory);
		const restored = await callRoom(runtime, 'participant', actor);
		assert.equal(restored.participant.answerVersion, 1);
		assert.deepEqual(restored.participant.answers, saveCommand.answers);
		const retried = await callRoom(runtime, 'command', { actor, command: saveCommand });
		assert.deepEqual(retried.receipt, saved.receipt);
		const submitCommand = {
			type: 'submit',
			requestId: crypto.randomUUID(),
			answerVersion: 1
		};
		const submitted = await callRoom(runtime, 'command', { actor, command: submitCommand });
		for (let index = 0; index < 140; index++) await issue(runtime, actor, { type: 'reconnect' });
		await runtime.dispose();
		runtime = await createRoomRuntime(directory);
		const currentActor = { ...actor, connectionId: crypto.randomUUID() };
		await issue(runtime, currentActor, { type: 'reconnect' });
		const submissionRetry = await callRoom(runtime, 'command', {
			actor: currentActor,
			command: submitCommand
		});
		assert.deepEqual(submissionRetry.receipt, submitted.receipt);
		assert.equal(submissionRetry.view.participant.status, 'submitted');
	} finally {
		await runtime.dispose();
	}
});

test('quiz WebSockets require an internal actor, project safe state and reject malformed commands', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'campus-quiz-room-'));
	const runtime = await createRoomRuntime(directory);
	try {
		await callRoom(runtime, 'initialize', input);
		await issue(runtime, actor, { type: 'join' });
		const refused = await runtime.dispatchFetch('http://localhost/socket', {
			headers: { Upgrade: 'websocket' }
		});
		assert.equal(refused.status, 403);
		const socket = await openSocket(runtime, actor);
		const rejection = nextMessage(socket);
		socket.send(JSON.stringify({ type: 'start', requestId: crypto.randomUUID(), role: 'teacher' }));
		assert.equal((await rejection).type, 'error');
		for (const type of ['join', 'reconnect', 'disconnect', 'start']) {
			const forbidden = nextMessage(socket);
			socket.send(JSON.stringify({ type, requestId: crypto.randomUUID() }));
			assert.equal((await forbidden).type, 'error', `${type} must not be accepted from a participant socket`);
		}
		socket.close();
		const teacherSocket = await openSocket(runtime, teacher);
		const forbiddenClose = nextMessage(teacherSocket);
		teacherSocket.send(JSON.stringify({ type: 'close', requestId: crypto.randomUUID() }));
		assert.equal((await forbiddenClose).type, 'error');
		assert.equal((await callRoom(runtime, 'teacher', {})).status, 'lobby');
		teacherSocket.close();
	} finally {
		await runtime.dispose();
	}
});

test('a complete 200-question multiple-choice answer snapshot is durably acknowledged', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'campus-quiz-room-'));
	const runtime = await createRoomRuntime(directory);
	const questions = Array.from({ length: 200 }, () => {
		const options = Array.from({ length: 12 }, (_, index) => ({
			id: crypto.randomUUID(),
			text: String(index)
		}));
		return {
			id: crypto.randomUUID(),
			type: 'multiple',
			prompt: 'Select the correct answer.',
			code: '',
			codeLanguage: '',
			options,
			correctOptionIds: [options[0].id]
		};
	});
	const answers = questions.map((question) => ({
		questionId: question.id,
		optionIds: question.options.map((option) => option.id)
	}));
	const command = { type: 'save_answers', requestId: crypto.randomUUID(), version: 1, answers };
	assert.ok(new TextEncoder().encode(JSON.stringify(command)).byteLength > 65536);
	try {
		await callRoom(runtime, 'initialize', { ...input, content: { ...input.content, questions } });
		await issue(runtime, actor, { type: 'join' });
		await issue(runtime, teacher, { type: 'start' });
		const socket = await openSocket(runtime, actor);
		const acknowledgement = nextMessage(socket, (message) => message.type === 'ack');
		socket.send(JSON.stringify(command));
		const result = await acknowledgement;
		assert.equal(result.receipt.answerVersion, 1);
		assert.equal(result.view.participant.answers.length, 200);
		assert.equal((await callRoom(runtime, 'teacher', {})).participants[0].answeredCount, 200);
		socket.close();
	} finally {
		await runtime.dispose();
	}
});

test('forty participants can save a maximum-size quiz and recover every confirmed answer after restart', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'campus-quiz-room-'));
	let runtime = await createRoomRuntime(directory);
	const questions = Array.from({ length: 200 }, () => {
		const options = Array.from({ length: 12 }, (_, index) => ({
			id: crypto.randomUUID(),
			text: String(index)
		}));
		return {
			id: crypto.randomUUID(),
			type: 'multiple',
			prompt: 'Select an answer.',
			code: '',
			codeLanguage: '',
			options,
			correctOptionIds: [options[0].id]
		};
	});
	const roster = Array.from({ length: 40 }, (_, index) => ({
		id: crypto.randomUUID(),
		name: `Fictional Student ${index}`
	}));
	const actors = roster.map((entry, index) => ({
		kind: 'participant',
		participantId: entry.id,
		credentialHash: index.toString(16).padStart(64, '0'),
		connectionId: crypto.randomUUID()
	}));
	const answers = questions.map((question) => ({
		questionId: question.id,
		optionIds: question.options.map((option) => option.id)
	}));
	try {
		await callRoom(runtime, 'initialize', {
			...input,
			roster,
			content: { ...input.content, durationSeconds: 600, questions }
		});
		for (const issuingActor of actors) await issue(runtime, issuingActor, { type: 'join' });
		await issue(runtime, teacher, { type: 'start' });
		for (const issuingActor of actors) {
			const saved = await issue(runtime, issuingActor, {
				type: 'save_answers',
				version: 1,
				answers
			});
			assert.equal(saved.receipt.answerVersion, 1);
		}
		await runtime.dispose();
		runtime = await createRoomRuntime(directory);
		const restored = await callRoom(runtime, 'teacher', {});
		assert.equal(restored.participants.length, 40);
		assert.ok(restored.participants.every((participant) => participant.answeredCount === 200));
		assert.deepEqual((await callRoom(runtime, 'participant', actors[39])).participant.answers, answers);
		await issue(runtime, teacher, { type: 'close' });
		await callRoom(runtime, 'purge', {});
		assert.equal((await runtime.dispatchFetch('http://localhost/teacher', { method: 'POST', body: '{}' })).status, 422);
	} finally {
		await runtime.dispose();
	}
});

test('the durable alarm expires a quiz without a student request and refuses late answers', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'campus-quiz-room-'));
	const runtime = await createRoomRuntime(directory);
	try {
		await callRoom(runtime, 'initialize', {
			...input,
			content: { ...input.content, durationSeconds: 1 }
		});
		await issue(runtime, actor, { type: 'join' });
		const socket = await openSocket(runtime, teacher);
		const expired = nextMessage(socket, (message) => message.view?.participants?.[0]?.status === 'expired');
		await issue(runtime, teacher, { type: 'start' });
		const notification = await expired;
		assert.ok(notification.view.serverNow >= notification.view.participants[0].deadlineAt);
		const response = await runtime.dispatchFetch('http://localhost/command', {
			method: 'POST',
			body: JSON.stringify({
				actor,
				command: {
					type: 'save_answers',
					requestId: crypto.randomUUID(),
					version: 1,
					answers: [{ questionId, optionIds: [correctOptionId] }]
				}
			})
		});
		assert.equal(response.status, 422);
		socket.close();
	} finally {
		await runtime.dispose();
	}
});

test('an unchecked claim cannot receive an automatic zero and stays deferred after restart', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'campus-quiz-room-'));
	let runtime = await createRoomRuntime(directory);
	try {
		await callRoom(runtime, 'initialize', input);
		await issue(runtime, teacher, { type: 'start' });
		await issue(runtime, actor, { type: 'join' });
		const { revision, participants } = await callRoom(runtime, 'teacher', {});
		assert.equal(participants[0].status, 'awaiting_admission');
		const command = { type: 'close', requestId: crypto.randomUUID() };
		const denied = await callRoom(runtime, 'rpc', { method: 'command', actor: teacher, command });
		assert.equal(denied.error.code, 'version_conflict');
		const review = { revision, decisions: [{ participantId, decision: 'defer' }] };
		await issue(runtime, teacher, { ...command, review });
		await runtime.dispose();
		runtime = await createRoomRuntime(directory);
		const restored = await callRoom(runtime, 'participant', actor);
		assert.equal(restored.participant.status, 'deferred');
		assert.equal(restored.reviewAvailable, false);
		assert.equal((await callRoom(runtime, 'teacher', {})).participants[0].points, null);
	} finally {
		await runtime.dispose();
	}
});

test('quiz initialization is immutable and an absent-only retake gets a separate durable room', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'campus-quiz-room-'));
	const runtime = await createRoomRuntime(directory);
	try {
		await callRoom(runtime, 'initialize', input);
		await callRoom(runtime, 'initialize', input);
		const changed = await runtime.dispatchFetch('http://localhost/initialize', {
			method: 'POST',
			body: JSON.stringify({ ...input, content: { ...input.content, title: 'Changed' } })
		});
		assert.equal(changed.status, 422);
		await issue(runtime, teacher, { type: 'start' });
		const running = await callRoom(runtime, 'teacher', {});
		await issue(runtime, teacher, {
			type: 'close',
			review: { revision: running.revision, decisions: [{ participantId, decision: 'absence' }] }
		});
		const retakeId = crypto.randomUUID();
		const retakeInput = {
			id: retakeId,
			participantIds: [participantId],
			protectedParticipantIds: [],
			shuffleSeed: 'fictional-retake-seed',
			createdAt: Date.now()
		};
		const retake = await callRoom(runtime, 'retake', retakeInput);
		assert.equal(retake.id, retakeId);
		assert.equal(retake.status, 'lobby');
		assert.equal(retake.participants[0].status, 'not_joined');
		assert.equal(retake.participants[0].points, null);
		assert.doesNotMatch(JSON.stringify(retake), /correctOptionIds|credentialHash/);
		const retry = await callRoom(runtime, 'retake', retakeInput);
		assert.equal(retry.id, retakeId);
		const target = await callRoom(runtime, `teacher?id=${retakeId}`, {});
		assert.equal(target.id, retakeId);
		const source = await callRoom(runtime, 'teacher', {});
		assert.equal(source.status, 'closed');
		assert.equal(source.participants[0].status, 'absent');
		const newcomerId = crypto.randomUUID();
		const newcomerInput = {
			...retakeInput,
			id: crypto.randomUUID(),
			participantIds: [participantId, newcomerId],
			newParticipants: [{ id: newcomerId, name: 'Fictional newcomer' }]
		};
		const newcomerRoom = await callRoom(runtime, 'retake', newcomerInput);
		assert.deepEqual(
			newcomerRoom.participants.map((entry) => entry.id),
			newcomerInput.participantIds
		);
		assert.equal(newcomerRoom.participants[1].points, null);
		assert.deepEqual((await callRoom(runtime, 'retake', newcomerInput)).participants, newcomerRoom.participants);
		assert.equal((await callRoom(runtime, 'teacher', {})).participants.length, 1);
	} finally {
		await runtime.dispose();
	}
});

test('erasure retires an uninitialized empty lobby without repopulating it on a stale opening', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'campus-quiz-lobby-retirement-'));
	const runtime = await createRoomRuntime(directory);
	const id = crypto.randomUUID();
	const { roster, ...opening } = input;
	const rpc = (value) => callRoom(runtime, `rpc?id=${id}`, value);
	const retirement = { ...opening, id, sourceSessionId: crypto.randomUUID() };
	const erase = { method: 'eraseParticipant', participantId, retirement };
	try {
		assert.equal((await rpc({ method: 'teacherState' })).error.code, 'quiz_room_not_initialized');
		assert.deepEqual(await rpc(erase), { ok: true, method: 'eraseParticipant', value: { retired: true } });
		const closed = (await rpc({ method: 'teacherState' })).value;
		assert.equal(closed.status, 'closed');
		assert.equal(closed.startedAt, null);
		assert.deepEqual(closed.participants, []);
		assert.deepEqual(await rpc(erase), { ok: true, method: 'eraseParticipant', value: { retired: true } });
		assert.deepEqual((await rpc({ method: 'teacherState' })).value.participants, []);
		assert.equal(
			(await rpc({ method: 'initialize', input: { ...input, id } })).error.code,
			'quiz_room_identity_conflict'
		);
		assert.ok(!JSON.stringify(await callRoom(runtime, `storage-for-test?id=${id}`, {})).includes(roster[0].id));
		assert.deepEqual(await rpc({ method: 'purge' }), { ok: true, method: 'purge', value: null });
		assert.equal((await rpc({ method: 'initialize', input: { ...input, id } })).error.code, 'quiz_room_purged');

		const initialized = crypto.randomUUID();
		await callRoom(runtime, `rpc?id=${initialized}`, { method: 'eraseParticipant', participantId });
		const stale = await callRoom(runtime, `initialize?id=${initialized}`, { ...input, id: initialized });
		assert.equal(stale.status, 'lobby');
		assert.deepEqual(stale.participants, []);
		const existingLobby = await callRoom(runtime, `rpc?id=${initialized}`, {
			...erase,
			retirement: { ...retirement, id: initialized }
		});
		assert.deepEqual(existingLobby, { ok: true, method: 'eraseParticipant', value: { retired: true } });
		const lobby = await callRoom(runtime, `teacher?id=${initialized}`, {});
		assert.equal(lobby.status, 'closed');
		assert.deepEqual(lobby.participants, []);
		assert.deepEqual(
			await callRoom(runtime, `rpc?id=${initialized}`, { method: 'eraseParticipant', participantId }),
			existingLobby
		);

		const populated = crypto.randomUUID();
		const peer = { id: crypto.randomUUID(), name: 'Fictional peer' };
		await callRoom(runtime, `initialize?id=${populated}`, { ...input, id: populated, roster: [...roster, peer] });
		const peerLobbyErase = await callRoom(runtime, `rpc?id=${populated}`, {
			...erase,
			retirement: { ...retirement, id: populated }
		});
		assert.deepEqual(peerLobbyErase, { ok: true, method: 'eraseParticipant', value: { retired: false } });
		const peerLobby = await callRoom(runtime, `teacher?id=${populated}`, {});
		assert.equal(peerLobby.status, 'lobby');
		assert.deepEqual(
			peerLobby.participants.map(({ id }) => id),
			[peer.id]
		);

		await callRoom(runtime, 'initialize', input);
		await issue(runtime, teacher, { type: 'start' });
		const liveErase = await callRoom(runtime, 'rpc', {
			...erase,
			retirement: { ...retirement, id: sessionId, sourceSessionId: null }
		});
		assert.deepEqual(liveErase, { ok: true, method: 'eraseParticipant', value: { retired: false } });
		const live = await callRoom(runtime, 'teacher', {});
		assert.equal(live.status, 'running');
		assert.deepEqual(live.participants, []);
		await issue(runtime, teacher, { type: 'close' });
	} finally {
		await runtime.dispose();
	}
});

test('individual erasure removes active and excluded room identities without disturbing homonyms', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'campus-quiz-individual-erasure-'));
	let runtime = await createRoomRuntime(directory);
	const peer = {
		...actor,
		participantId: crypto.randomUUID(),
		credentialHash: 'b'.repeat(64),
		connectionId: crypto.randomUUID()
	};
	const peerAnswers = [{ questionId, optionIds: [incorrectOptionId] }];
	const erase = (path = 'rpc') =>
		callRoom(runtime, path, { method: 'eraseParticipant', participantId: actor.participantId });
	const creation = { ...input, roster: [...input.roster, { id: peer.participantId, name: input.roster[0].name }] };
	try {
		await callRoom(runtime, 'initialize', creation);
		await issue(runtime, actor, { type: 'join' });
		await issue(runtime, peer, { type: 'join' });
		const studentSocket = await openSocket(runtime, actor);
		const peerSocket = await openSocket(runtime, peer);
		const teacherSocket = await openSocket(runtime, teacher);
		await issue(runtime, teacher, { type: 'start' });
		const saved = await issue(runtime, actor, {
			type: 'save_answers',
			version: 1,
			answers: [{ questionId, optionIds: [correctOptionId] }]
		});
		await issue(runtime, peer, { type: 'save_answers', version: 1, answers: peerAnswers });
		const before = await callRoom(runtime, 'participant', peer);
		const removed = new Promise((resolve) => studentSocket.addEventListener('close', resolve, { once: true }));
		const refreshed = nextMessage(teacherSocket, (message) => message.view.participants.length === 1);
		assert.deepEqual(await erase(), { ok: true, method: 'eraseParticipant', value: null });
		await removed;
		assert.equal((await refreshed).view.participants[0].id, peer.participantId);
		assert.deepEqual((await callRoom(runtime, 'participant', peer)).participant, before.participant);
		assert.equal(
			(await callRoom(runtime, 'rpc', { method: 'participantState', actor })).error.code,
			'participant_not_found'
		);
		const kept = (await callRoom(runtime, 'sockets-for-test', {})).filter(({ ready }) => ready === 1);
		assert.ok(kept.some(({ connectionId }) => connectionId === peer.connectionId));
		const durable = JSON.stringify(await callRoom(runtime, 'storage-for-test', {}));
		for (const value of [actor.participantId, actor.connectionId, actor.credentialHash, saved.receipt.requestId])
			assert.ok(!durable.includes(value));
		await issue(runtime, teacher, { type: 'close' });
		peerSocket.close();
		teacherSocket.close();
		await runtime.dispose();
		runtime = await createRoomRuntime(directory);
		assert.deepEqual(await erase(), { ok: true, method: 'eraseParticipant', value: null });
		assert.equal((await callRoom(runtime, 'teacher', {})).participants[0].points, 0);
		const otherRoom = crypto.randomUUID();
		const path = (action) => `${action}?id=${otherRoom}`;
		const run = (issuingActor, command) =>
			callRoom(runtime, path('command'), {
				actor: issuingActor,
				command: { requestId: crypto.randomUUID(), ...command }
			});
		await callRoom(runtime, path('initialize'), { ...creation, id: otherRoom });
		await run(actor, { type: 'join' });
		await run(teacher, { type: 'start' });
		await run(teacher, { type: 'remove_expected', participantId });
		await run(teacher, {
			type: 'close',
			review: {
				revision: (await callRoom(runtime, path('teacher'), {})).revision,
				decisions: [{ participantId: peer.participantId, decision: 'absence' }]
			}
		});
		assert.equal((await erase(path('rpc'))).ok, true);
		const historical = JSON.stringify(await callRoom(runtime, path('storage-for-test'), {}));
		assert.ok(!historical.includes(participantId));
		assert.ok(!historical.includes(actor.credentialHash));

		const unopened = crypto.randomUUID();
		assert.equal((await erase(`rpc?id=${unopened}`)).ok, true);
		const initialized = await callRoom(runtime, `initialize?id=${unopened}`, { ...creation, id: unopened });
		assert.deepEqual(
			initialized.participants.map(({ id }) => id),
			[peer.participantId]
		);
	} finally {
		await runtime.dispose();
	}
});

test('abandoning an uninitialized quiz lobby prevents a delayed initialization', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'campus-quiz-recover-lobby-'));
	const runtime = await createRoomRuntime(directory);
	try {
		const rpc = (request) => callRoom(runtime, 'rpc', request);
		const { id, content, createdAt, shuffleSeed } = input;
		const abandonment = {
			method: 'command',
			actor: teacher,
			command: { type: 'abandon_lobby', requestId: crypto.randomUUID() },
			uninitializedLobby: { id, content, createdAt, shuffleSeed, sourceSessionId: null }
		};
		assert.equal((await rpc({ method: 'teacherState' })).error.code, 'quiz_room_not_initialized');
		const closed = await rpc(abandonment);
		assert.equal(closed.ok, true, JSON.stringify(closed));
		assert.equal(closed.value.view.status, 'closed');
		assert.equal(closed.value.view.startedAt, null);
		assert.deepEqual(closed.value.view.participants, []);
		assert.equal((await rpc({ method: 'initialize', input })).error.code, 'quiz_room_identity_conflict');
		assert.deepEqual((await rpc(abandonment)).value.receipt, closed.value.receipt);
	} finally {
		await runtime.dispose();
	}
});

test('abandoning a quiz lobby closes student sockets and durably revokes admission codes', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'campus-quiz-abandonment-'));
	let runtime = await createRoomRuntime(directory);
	try {
		await callRoom(runtime, 'initialize', input);
		const { value: code } = await callRoom(runtime, 'rpc', { method: 'accessCode', participantId });
		await issue(runtime, actor, { type: 'join' });
		const socket = await openSocket(runtime, actor);
		const disconnected = new Promise((resolve) => socket.addEventListener('close', resolve, { once: true }));
		const command = { type: 'abandon_lobby', requestId: crypto.randomUUID() };
		const rejected = await callRoom(runtime, 'rpc', { method: 'command', actor, command });
		assert.equal(rejected.error.code, 'forbidden');
		const completed = await callRoom(runtime, 'command', { actor: teacher, command });
		await disconnected;
		assert.equal(completed.view.status, 'closed');
		assert.equal(completed.view.startedAt, null);
		assert.deepEqual(completed.view.participants, []);
		await runtime.dispose();
		runtime = await createRoomRuntime(directory);
		const restored = await callRoom(runtime, 'teacher', {});
		assert.deepEqual(restored.participants, []);
		const rejectedCode = await callRoom(runtime, 'rpc', { method: 'resolveAccessCode', code });
		assert.equal(rejectedCode.error.status, 403);
		const stored = await callRoom(runtime, 'storage-for-test', {});
		assert.ok(!Object.keys(stored).some((key) => key.startsWith('admission-')));
		assert.deepEqual((await callRoom(runtime, 'command', { actor: teacher, command })).receipt, completed.receipt);
	} finally {
		await runtime.dispose();
	}
});

test('purging refuses lobby and running rooms without losing saved answers or closing sockets', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'campus-quiz-purge-guard-'));
	const runtime = await createRoomRuntime(directory);
	try {
		await callRoom(runtime, 'initialize', input);
		const lobbyRefusal = await callRoom(runtime, 'rpc', { method: 'purge' });
		assert.equal(lobbyRefusal.ok, false);
		assert.equal(lobbyRefusal.error.kind, 'domain');
		assert.equal(lobbyRefusal.error.code, 'invalid_state');
		assert.equal((await callRoom(runtime, 'teacher', {})).status, 'lobby');
		await issue(runtime, actor, { type: 'join' });
		await issue(runtime, teacher, { type: 'start' });
		await issue(runtime, actor, {
			type: 'save_answers',
			version: 1,
			answers: [{ questionId, optionIds: [correctOptionId] }]
		});
		const socket = await openSocket(runtime, actor);
		const runningRefusal = await callRoom(runtime, 'rpc', { method: 'purge' });
		assert.equal(runningRefusal.ok, false);
		assert.equal(runningRefusal.error.code, 'invalid_state');
		const restored = await callRoom(runtime, 'participant', actor);
		assert.equal(restored.status, 'running');
		assert.deepEqual(restored.participant.answers, [{ questionId, optionIds: [correctOptionId] }]);
		const acknowledged = nextMessage(socket, (message) => message.type === 'ack');
		socket.send(
			JSON.stringify({
				type: 'save_answers',
				requestId: crypto.randomUUID(),
				version: 2,
				answers: [{ questionId, optionIds: [incorrectOptionId] }]
			})
		);
		assert.equal((await acknowledged).receipt.answerVersion, 2);
		socket.close();
	} finally {
		await runtime.dispose();
	}
});

test('purging a closed quiz removes durable answers, closes sockets and permanently rejects resurrection', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'campus-quiz-room-'));
	let runtime = await createRoomRuntime(directory);
	try {
		await callRoom(runtime, 'initialize', input);
		await issue(runtime, actor, { type: 'join' });
		await issue(runtime, teacher, { type: 'start' });
		const socket = await openSocket(runtime, actor);
		const reviewed = await callRoom(runtime, 'teacher', {});
		await issue(runtime, teacher, {
			type: 'close',
			review: { revision: reviewed.revision, decisions: [{ participantId, decision: 'blank' }] }
		});
		const closed = new Promise((resolve) => socket.addEventListener('close', resolve, { once: true }));
		await callRoom(runtime, 'purge', {});
		await closed;
		socket.close();
		const response = await runtime.dispatchFetch('http://localhost/teacher', {
			method: 'POST',
			body: '{}'
		});
		assert.equal(response.status, 422);
		assert.equal((await response.json()).message, 'quiz_room_purged');
		await runtime.dispose();
		runtime = await createRoomRuntime(directory);
		const reopened = await runtime.dispatchFetch('http://localhost/initialize', {
			method: 'POST',
			body: JSON.stringify(input)
		});
		assert.equal(reopened.status, 422);
		assert.equal((await reopened.json()).message, 'quiz_room_purged');
		await callRoom(runtime, 'purge', {});
	} finally {
		await runtime.dispose();
	}
});

test('annual SQL persists room acknowledgements and resumes against the real durable binding', async () => {
	const load = (path) => tsImport('../../src/lib/server/' + path, import.meta.url);
	const [
		{ createDatabase },
		{ quizRuns, annualReceipts },
		{ seedPublicationFixtures },
		{ seedNativeQuizFixtures },
		annual
	] = await Promise.all([
		load('db/index.ts'),
		load('db/schema.ts'),
		load('db/testing/publication-fixtures.ts'),
		load('db/testing/quiz-fixtures.ts'),
		load('teaching/annual.ts')
	]);
	const directory = await mkdtemp(join(tmpdir(), 'campus-annual-rooms-'));
	let runtime = await createRoomRuntime(directory);
	const client = createClient({ url: ':memory:' });
	const db = createDatabase(client);
	try {
		await migrate(db, { migrationsFolder: './drizzle' });
		const fixtures = await seedPublicationFixtures(db);
		const quiz = await seedNativeQuizFixtures(db, fixtures);
		const rooms = [crypto.randomUUID(), crypto.randomUUID()].sort();
		const path = (action, id) => `${action}?id=${id}`;
		const command = (id, actor, type) =>
			callRoom(runtime, path('command', id), { actor, command: { type, requestId: crypto.randomUUID() } });
		for (const id of rooms) {
			await callRoom(runtime, path('initialize', id), { ...input, id });
			await command(id, actor, 'join');
			await command(id, teacher, 'start');
			const { revision } = await callRoom(runtime, path('teacher', id), {});
			await callRoom(runtime, path('command', id), {
				actor: teacher,
				command: {
					type: 'close',
					requestId: crypto.randomUUID(),
					review: { revision, decisions: [{ participantId, decision: 'defer' }] }
				}
			});
		}
		await db.insert(quizRuns).values(
			rooms.map((id) => ({
				id,
				teacherId: fixtures.teacher,
				quizId: quiz.quizId,
				contextId: quiz.contextId,
				status: 'closed'
			}))
		);
		const year = '2026-2027';
		const { selected } = await annual.getAnnualData(db, fixtures.teacher, year);
		const purge = {
			academicYear: year,
			action: 'purge',
			reviewToken: selected.reviewToken,
			requestId: crypto.randomUUID(),
			typedYear: year,
			pdfsKept: true,
			moduleChoices: [...new Set(selected.contexts.map(({ moduleId }) => moduleId))].map((moduleId) => ({
				moduleId,
				decision: 'pause'
			}))
		};
		const purgeOne = async (id) => {
			const result = await callRoom(runtime, path('rpc', id), { method: 'purge' });
			assert.equal(result.ok, true);
			assert.equal(result.method, 'purge');
		};
		await assert.rejects(
			annual.decideAnnualYear(db, fixtures.teacher, purge, {
				purgeQuizRun: async (id) => {
					if (id === rooms[1]) throw new Error('Fictional interrupted request');
					await purgeOne(id);
				}
			}),
			/Fictional interrupted request/
		);
		assert.deepEqual((await db.select().from(annualReceipts))[0].pendingQuizRunIds, rooms.slice(1));
		assert.equal((await annual.getAnnualData(db, fixtures.teacher, year)).selected.quizCleanupPending, 1);
		assert.equal((await callRoom(runtime, path('teacher', rooms[1]), {})).status, 'closed');
		assert.equal((await callRoom(runtime, path('rpc', rooms[0]), { method: 'teacherState' })).ok, false);
		const retried = [];
		assert.deepEqual(
			await annual.resumeAnnualQuizCleanup(db, fixtures.teacher, year, {
				purgeQuizRun: async (id) => {
					retried.push(id);
					await purgeOne(id);
				}
			}),
			{ remaining: 0 }
		);
		assert.deepEqual(retried, rooms.slice(1));
		const [completed] = await db.select().from(annualReceipts);
		assert.deepEqual(await annual.decideAnnualYear(db, fixtures.teacher, purge), completed.receipt);
		await runtime.dispose();
		runtime = await createRoomRuntime(directory);
		for (const id of rooms) {
			const retry = await callRoom(runtime, path('rpc', id), { method: 'initialize', input: { ...input, id } });
			assert.equal(retry.ok, false);
			assert.equal(retry.error.code, 'quiz_room_purged');
		}
	} finally {
		client.close();
		await runtime.dispose();
	}
});
