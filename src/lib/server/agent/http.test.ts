import { POST as createAgentClass } from '../../../routes/api/agent/classes/+server.js';
import { PATCH as patchAgentModule } from '../../../routes/api/agent/modules/[moduleId]/+server.js';
import { GET as readRoster, POST as addRoster } from '../../../routes/api/agent/roster/+server.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import { randomBytes } from 'node:crypto';
import { migrate } from 'drizzle-orm/libsql/migrator';
import type { RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import { createDatabase, createTursoClient } from '../db/index.js';
import { user, apikey, modules, resources } from '../db/schema.js';
import { approvalChallengeSchema, approvalHeaders } from '../../mcp/confirmation.js';
import { eq } from 'drizzle-orm';
import { createAuth, type Auth } from '../auth.js';
import { issueAgentKey, revokeAgentKey } from './keys.js';
vi.mock('$app/env/private', () => ({
	ORIGIN: 'https://campus.example.test',
	BETTER_AUTH_SECRET: 'fictional-agent-http-test-settings-123456789',
	TURSO_DATABASE_URL: 'https://database.fixture.invalid',
	TURSO_AUTH_TOKEN: 'fictional-only'
}));
vi.mock('../db/index.js', async (importOriginal) => ({
	...(await importOriginal<typeof import('../db/index.js')>()),
	createTursoClient: vi.fn()
}));
import { agentRead, agentWrite } from './http.js';
import { POST as publicKeyManagement } from '../../../routes/api/auth/[...all]/+server.js';

let client: Client, auth: Auth, key: Awaited<ReturnType<typeof issueAgentKey>>;
import { GET as proposalContext } from '../../../routes/api/agent/correction-context/+server.js';
import { POST as proposalCreate } from '../../../routes/api/agent/proposals/+server.js';
import { GET as quizContext } from '../../../routes/api/agent/quizzes/context/+server.js';
import { POST as quizCreate } from '../../../routes/api/agent/quizzes/+server.js';
import { PATCH as quizPatch } from '../../../routes/api/agent/quizzes/[quizId]/+server.js';
import { POST as teacherDecision } from '../../../routes/api/teaching/proposals/[proposalId]/decision/+server.js';
const origin = 'https://campus.example.test',
	operation = vi.fn(async () => ({ saved: true }));
const endpoint = agentWrite(
	'create',
	z.strictObject({ title: z.string().min(1), rubric: z.object({}).optional() }),
	operation
);
function event(body = '{"title":"Demo"}', headers: Record<string, string> = {}): RequestEvent {
	const request = new Request(origin + '/api/agent/modules', {
		method: 'POST',
		body,
		headers: { 'content-type': 'application/json', ...headers }
	});
	return {
		request,
		url: new URL(request.url),
		params: {},
		locals: { user: { id: 'teacher', role: 'teacher' }, session: { userId: 'teacher' } }
	} as unknown as RequestEvent;
}
function authorized(body?: string, headers: Record<string, string> = {}) {
	return event(body, { authorization: 'Bearer ' + key.key, ...headers });
}
beforeEach(async () => {
	client = createClient({ url: ':memory:' });
	await migrate(createDatabase(client), { migrationsFolder: './drizzle' });
	await createDatabase(client)
		.insert(user)
		.values({ id: 'teacher', name: 'Teacher Demo', email: 'teacher@example.test' });
	auth = await createAuth({ ORIGIN: origin, BETTER_AUTH_SECRET: randomBytes(32).toString('hex') }, client);
	key = await issueAgentKey(auth, client, 'teacher@example.test');
	vi.mocked(createTursoClient).mockReturnValue(
		new Proxy(client, {
			get(target, property) {
				if (property === 'close') return () => {};
				const value = Reflect.get(target, property, target);
				return typeof value === 'function' ? value.bind(target) : value;
			}
		})
	);
	vi.mocked(createTursoClient).mockClear();
	operation.mockClear();
});
afterEach(() => {
	client.close();
	vi.restoreAllMocks();
});

describe('Agent HTTP boundary', () => {
	it('rejects cookie-only access before auth runtime, body decoding or teaching access', async () => {
		const response = await endpoint(event('not json', { cookie: 'session=demo' }));
		expect(response.status).toBe(401);
		expect(response.headers.get('cache-control')).toContain('no-store');
		expect(createTursoClient).not.toHaveBeenCalled();
		expect(operation).not.toHaveBeenCalled();
	});
	it('rejects cross-origin browser requests but accepts an authenticated stdio client without Origin', async () => {
		expect((await endpoint(authorized(undefined, { origin: 'https://other.example.test' }))).status).toBe(403);
		expect((await endpoint(authorized(undefined, { 'sec-fetch-site': 'cross-site' }))).status).toBe(403);
		expect(createTursoClient).not.toHaveBeenCalled();
		expect((await endpoint(authorized())).status).toBe(200);
		expect(operation).toHaveBeenCalledTimes(1);
	});
	it('reports malformed, oversized and invalid imports without invoking the teaching operation', async () => {
		expect((await endpoint(authorized('{'))).status).toBe(400);
		expect((await endpoint(authorized('a'.repeat(256001)))).status).toBe(413);
		expect((await endpoint(authorized(undefined, { 'content-type': 'text/plain' }))).status).toBe(415);
		const invalid = await endpoint(authorized('{"title":"","scores":[]}'));
		expect(invalid.status).toBe(422);
		expect(await invalid.json()).toHaveProperty('fields.title');
		expect(operation).not.toHaveBeenCalled();
	});
	it('bounds the encoded response even when no JSON-RPC envelope is used', async () => {
		const result = { name: '🌱"'.repeat(166_664) };
		const read = agentRead(async () => result);
		const fits = await read(authorized());
		expect(fits.status).toBe(200);
		expect((await fits.arrayBuffer()).byteLength).toBe(999_995);

		result.name += '🌱"';
		const oversized = await read(authorized());
		expect(oversized.status).toBe(413);
		expect(oversized.headers.get('cache-control')).toContain('no-store');
		expect(await oversized.json()).toMatchObject({ failure: { code: 'RESPONSE_TOO_LARGE' } });
	});
	it('preserves the API-key quota and retry delay through the auth runtime', async () => {
		const now = new Date();
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(now);
		try {
			await client.execute({
				sql: 'UPDATE apikey SET request_count = rate_limit_max, last_request = ? WHERE id = ?',
				args: [now.getTime() - 38001, key.id]
			});
			const response = await endpoint(authorized('not json'));
			expect(response.status).toBe(429);
			expect(response.headers.get('retry-after')).toBe('22');
			expect(response.headers.get('cache-control')).toContain('no-store');
			expect(await response.json()).toMatchObject({
				failure: { code: 'RATE_LIMITED', recovery: 'RETRY_IDENTICAL', retryAfterSeconds: 22 }
			});
			expect(operation).not.toHaveBeenCalled();
		} finally {
			vi.useRealTimers();
		}
	});
	it.each([
		[
			'nested timeout',
			new Error('PRIVATE_WRAPPER_MARKER', { cause: new DOMException('PRIVATE_TIMEOUT_MARKER', 'TimeoutError') }),
			'UNAVAILABLE',
			'RETRY_IDENTICAL'
		],
		[
			'storage HTTP failure',
			Object.assign(new Error('PRIVATE_STORAGE_MARKER'), { code: 'HTTP_SERVER_ERROR' }),
			'UNAVAILABLE',
			'RETRY_IDENTICAL'
		],
		[
			'active transaction',
			Object.assign(new Error('PRIVATE_TRANSACTION_MARKER'), { code: 'TRANSACTION_ACTIVE' }),
			'UNAVAILABLE',
			'RETRY_IDENTICAL'
		],
		[
			'unknown failure',
			Object.assign(new Error('PRIVATE_UNKNOWN_MARKER'), { code: 'PRIVATE_UNKNOWN_CODE' }),
			'INTERNAL_ERROR',
			'NONE'
		]
	])('returns safe retry guidance for %s', async (_label, cause, code, recovery) => {
		operation.mockRejectedValueOnce(cause);
		const response = await endpoint(authorized());
		expect(response.status).toBe(503);
		expect(response.headers.get('cache-control')).toContain('no-store');
		const body = await response.text();
		expect(body).not.toContain('PRIVATE_');
		expect(JSON.parse(body)).toMatchObject({ failure: { code, recovery } });
	});
	it('requires the rubric scope in addition to the module write scope', async () => {
		await createDatabase(client)
			.update(apikey)
			.set({ permissions: JSON.stringify({ 'module-drafts': ['create'] }) })
			.where(eq(apikey.id, key.id));
		expect((await endpoint(authorized('{"title":"Demo","rubric":{}}'))).status).toBe(403);
		expect(operation).not.toHaveBeenCalled();
		expect((await endpoint(authorized())).status).toBe(200);
	});
	it('returns a written approval challenge through the auth runtime before removing a resource', async () => {
		const db = createDatabase(client);
		const moduleId = crypto.randomUUID();
		const resourceId = crypto.randomUUID();
		await db.insert(modules).values({ id: moduleId, title: 'Fictional module' });
		await db.insert(resources).values({
			id: resourceId,
			moduleId,
			label: 'Fictional resource',
			url: 'https://resource.example.test',
			kind: 'course'
		});
		const body = JSON.stringify({
			version: 2,
			requestId: crypto.randomUUID(),
			moduleId,
			expectedRevision: 1,
			patch: {},
			remove: { resources: [resourceId] }
		});
		const url = new URL(origin + '/api/agent/modules/' + moduleId);
		const send = (headers: Record<string, string> = {}) => {
			const base = authorized(body, headers);
			const request = new Request(url, { method: 'PATCH', body, headers: base.request.headers });
			return patchAgentModule({ ...base, request, url, params: { moduleId } } as Parameters<
				typeof patchAgentModule
			>[0]);
		};

		const pending = await send();
		expect(pending.status).toBe(409);
		const payload = await pending.json();
		expect(payload).toMatchObject({ failure: { code: 'APPROVAL_REQUIRED' } });
		const { review } = z.object({ review: approvalChallengeSchema }).parse(payload);
		expect(review.question).toContain('Fictional resource');
		expect(await db.select().from(resources).where(eq(resources.id, resourceId))).toHaveLength(1);

		const confirmed = await send({ [approvalHeaders.challenge]: review.challenge, [approvalHeaders.answer]: 'Oui' });
		expect(confirmed.status).toBe(200);
		expect(await db.select().from(resources).where(eq(resources.id, resourceId))).toHaveLength(0);
	});
	it('rejects revoked keys before reads and writes', async () => {
		await revokeAgentKey(client, 'teacher@example.test', key.id);
		expect((await endpoint(authorized())).status).toBe(401);
		expect((await agentRead(operation)(authorized())).status).toBe(401);
		expect(operation).not.toHaveBeenCalled();
	});
	it('refuses correction reads and writes for existing module-only keys before decoding', async () => {
		expect((await proposalContext(authorized())).status).toBe(401);
		expect((await proposalCreate(authorized('not JSON'))).status).toBe(401);
		const issued = await issueAgentKey(auth, client, 'teacher@example.test', 'Corrections', 1, true);
		const e = event('not JSON', { authorization: 'Bearer ' + issued.key });
		expect((await proposalCreate(e)).status).toBe(400);
		expect((await teacherDecision({ ...e, locals: { user: null, session: null } })).status).toBe(401);
	});
	it('keeps public API-key management blocked even for an authenticated teacher', async () => {
		const e = {
			...authorized(),
			url: new URL(origin + '/api/auth/api-key/create'),
			params: { all: 'api-key/create' }
		} as Parameters<typeof publicKeyManagement>[0];
		const response = await publicKeyManagement(e);
		expect(response.status).toBe(403);
		expect(response.headers.get('cache-control')).toContain('no-store');
		expect(createTursoClient).not.toHaveBeenCalled();
	});
	it('checks dedicated roster rights before decoding or reading and accepts an opted-in key', async () => {
		expect((await createAgentClass(authorized('not json'))).status).toBe(401);
		expect((await readRoster(authorized())).status).toBe(401);
		expect((await addRoster(authorized('not json'))).status).toBe(401);
		const issued = await issueAgentKey(auth, client, 'teacher@example.test', 'Roster', 1, false, false, true);
		const headers = { authorization: 'Bearer ' + issued.key };
		const input = { id: crypto.randomUUID(), name: 'Roster Demo', academicYear: '2026-2027' };
		const response = await createAgentClass(event(JSON.stringify(input), headers));
		expect(response.status).toBe(200);
		expect(response.headers.get('cache-control')).toContain('no-store');
		expect(await response.json()).toEqual({ id: input.id });
		expect((await addRoster(event('not json', headers))).status).toBe(400);
		const e = event(undefined, headers);
		e.url.searchParams.set('classId', input.id);
		expect((await readRoster(e)).status).toBe(200);
	});
	it('requires quiz permission before reading context or decoding a quiz write', async () => {
		expect((await quizContext(authorized())).status).toBe(401);
		expect((await quizCreate(authorized('not JSON'))).status).toBe(401);
		expect(
			(
				await quizPatch({
					...authorized('not JSON'),
					params: { quizId: crypto.randomUUID() }
				} as Parameters<typeof quizPatch>[0])
			).status
		).toBe(401);
		const issued = await issueAgentKey(auth, client, 'teacher@example.test', 'Quizzes', 1, false, true);
		const e = event('not JSON', { authorization: 'Bearer ' + issued.key });
		expect((await quizCreate(e)).status).toBe(400);
	});
});
