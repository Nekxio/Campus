import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { error } from '@sveltejs/kit';
import { APIError } from 'better-auth/api';
import type { Client } from '@libsql/client/web';

const { settings } = vi.hoisted(() => ({
	settings: {
		ORIGIN: 'https://fixture.invalid',
		BETTER_AUTH_SECRET: 'fictional-isolated-runtime-settings-123456789',
		TURSO_DATABASE_URL: 'https://database.fixture.invalid',
		TURSO_AUTH_TOKEN: 'fictional-only'
	}
}));
vi.mock('$app/env/private', () => settings);
vi.mock('../auth.js', () => ({ createAuth: vi.fn() }));
vi.mock('../db/index.js', () => ({ createTursoClient: vi.fn(), validateTursoSettings: vi.fn() }));
import { createAuth } from '../auth.js';
import { createTursoClient } from '../db/index.js';

const client = () => ({ close: vi.fn() }) as unknown as Client;
let withAuth: typeof import('./runtime.js').withAuth;
let withPrivateClient: typeof import('./runtime.js').withPrivateClient;
const initialSettings = { ...settings };
beforeEach(async () => {
	vi.resetAllMocks();
	vi.resetModules();
	Object.assign(settings, initialSettings);
	({ withAuth, withPrivateClient } = await import('./runtime.js'));
});
afterEach(() => vi.restoreAllMocks());

describe('Private request client lifetime', () => {
	it('opens an independently configured client and always closes it without auth initialization', async () => {
		const first = client();
		const second = client();
		vi.mocked(createTursoClient).mockReturnValueOnce(first).mockReturnValueOnce(second);
		expect(await withPrivateClient(async (value, origin) => ({ sameClient: value === first, origin }))).toEqual({
			sameClient: true,
			origin: 'https://fixture.invalid'
		});
		await withPrivateClient(async (value) => {
			expect(value).toBe(second);
		});
		expect(first.close).toHaveBeenCalledTimes(1);
		expect(second.close).toHaveBeenCalledTimes(1);
		expect(createAuth).not.toHaveBeenCalled();
	});
	it('retains domain errors and redacts driver errors while closing the client', async () => {
		const current = client();
		vi.mocked(createTursoClient).mockReturnValue(current);
		await expect(withPrivateClient(async () => error(409, 'Fixture revision conflict'))).rejects.toMatchObject({
			status: 409,
			body: { message: 'Fixture revision conflict' }
		});
		await expect(
			withPrivateClient(async () => {
				throw new Error('PRIVATE_DRIVER_MARKER');
			})
		).rejects.toMatchObject({
			status: 503,
			body: { message: 'La connexion privée est temporairement indisponible.' }
		});
		expect(current.close).toHaveBeenCalledTimes(2);
	});
	it('fails closed on unavailable configuration before running the operation', async () => {
		vi.mocked(createTursoClient).mockImplementation(() => {
			throw new Error('PRIVATE_SETTINGS_MARKER');
		});
		const operation = vi.fn();
		await expect(withPrivateClient(operation)).rejects.toMatchObject({
			status: 503,
			body: { message: 'La connexion privée doit être configurée.' }
		});
		expect(operation).not.toHaveBeenCalled();
	});
	it('retries failed initialization and reuses the result with a fresh client', async () => {
		const failed = client();
		const first = client();
		const second = client();
		const auth = {} as Awaited<ReturnType<typeof createAuth>>;
		vi.mocked(createTursoClient).mockReturnValueOnce(failed).mockReturnValueOnce(first).mockReturnValueOnce(second);
		vi.mocked(createAuth).mockRejectedValueOnce(new Error('PRIVATE_AUTH_MARKER')).mockResolvedValueOnce(auth);
		const operation = vi.fn(async () => true);
		await expect(withAuth(operation)).rejects.toMatchObject({
			status: 503,
			body: { message: 'La connexion privée doit être configurée.' }
		});
		expect(operation).not.toHaveBeenCalled();
		expect(await withAuth(operation)).toBe(true);
		expect(await withAuth(operation)).toBe(true);
		expect(operation.mock.calls).toEqual([
			[auth, first, settings.ORIGIN],
			[auth, second, settings.ORIGIN]
		]);
		expect(createAuth).toHaveBeenCalledTimes(2);
		for (const current of [failed, first, second]) expect(current.close).toHaveBeenCalledExactlyOnceWith();
	});
	it('keeps simultaneous cold requests independent until an instance is ready', async () => {
		const first = client();
		const second = client();
		const warm = client();
		const pending = Promise.withResolvers<Awaited<ReturnType<typeof createAuth>>>();
		const firstAuth = {} as Awaited<ReturnType<typeof createAuth>>;
		const secondAuth = {} as Awaited<ReturnType<typeof createAuth>>;
		vi.mocked(createTursoClient).mockReturnValueOnce(first).mockReturnValueOnce(second).mockReturnValueOnce(warm);
		vi.mocked(createAuth).mockReturnValueOnce(pending.promise).mockResolvedValueOnce(secondAuth);

		const firstRequest = withAuth(async (auth, current) => ({ auth, current }));
		try {
			const secondRequest = await withAuth(async (auth, current) => ({ auth, current }));
			expect(secondRequest.auth).toBe(secondAuth);
			expect(secondRequest.current).toBe(second);
			expect(first.close).not.toHaveBeenCalled();
			expect(second.close).toHaveBeenCalledOnce();
		} finally {
			pending.resolve(firstAuth);
		}
		const firstResult = await firstRequest;
		expect(firstResult.auth).toBe(firstAuth);
		expect(firstResult.current).toBe(first);
		expect(first.close).toHaveBeenCalledOnce();
		const warmRequest = await withAuth(async (auth, current) => ({ auth, current }));
		expect(warmRequest.auth).toBe(secondAuth);
		expect(warmRequest.current).toBe(warm);
		expect(warm.close).toHaveBeenCalledOnce();
		expect(createAuth).toHaveBeenCalledTimes(2);
	});
	it('initializes a new instance when the database binding changes', async () => {
		const first = client();
		const second = client();
		const firstAuth = {} as Awaited<ReturnType<typeof createAuth>>;
		const secondAuth = {} as Awaited<ReturnType<typeof createAuth>>;
		vi.mocked(createTursoClient).mockReturnValueOnce(first).mockReturnValueOnce(second);
		vi.mocked(createAuth).mockResolvedValueOnce(firstAuth).mockResolvedValueOnce(secondAuth);

		const identify = async (auth: typeof firstAuth) => auth;
		expect(await withAuth(identify)).toBe(firstAuth);
		settings.TURSO_AUTH_TOKEN = 'fictional-rotated-token';
		expect(await withAuth(identify)).toBe(secondAuth);
		expect(createAuth).toHaveBeenCalledTimes(2);
		expect(createTursoClient).toHaveBeenLastCalledWith(settings.TURSO_DATABASE_URL, settings.TURSO_AUTH_TOKEN);
	});
	it('reports only an allowlisted failure category and stage, never private error contents', async () => {
		const logger = vi.spyOn(console, 'error').mockImplementation(() => {});
		const current = client();
		vi.mocked(createTursoClient).mockReturnValue(current);
		vi.mocked(createAuth).mockRejectedValueOnce(new Error('PRIVATE_INITIALIZATION_MARKER'));
		await expect(withAuth(async () => true)).rejects.toMatchObject({ status: 503 });
		expect(logger).toHaveBeenCalledExactlyOnceWith(
			JSON.stringify({
				event: 'campus.private.unavailable',
				phase: 'auth-initialization',
				reason: 'UNCLASSIFIED'
			})
		);
		expect(JSON.stringify(logger.mock.calls)).not.toContain('PRIVATE_');
		logger.mockClear();
		vi.mocked(createAuth).mockResolvedValue({} as Awaited<ReturnType<typeof createAuth>>);
		const driver = Object.assign(new Error('PRIVATE_DRIVER_MARKER'), { code: 'SQLITE_ERROR' });
		await expect(
			withAuth(async () => {
				throw new Error('PRIVATE_QUERY_MARKER', { cause: driver });
			})
		).rejects.toMatchObject({ status: 503 });
		expect(logger).toHaveBeenCalledExactlyOnceWith(
			JSON.stringify({
				event: 'campus.private.unavailable',
				phase: 'operation',
				reason: 'SQLITE_ERROR'
			})
		);
		expect(JSON.stringify(logger.mock.calls)).not.toContain('PRIVATE_');
		expect(current.close).toHaveBeenCalledTimes(2);
	});
});

it.each([
	[new Error('Too many subrequests. PRIVATE_WORKER_MARKER'), 'WORKER_SUBREQUEST_LIMIT'],
	[
		Object.assign(new Error('PRIVATE_NETWORK_MARKER', { cause: new Error('Too many subrequests.') }), {
			code: 'FETCH_ERROR'
		}),
		'WORKER_SUBREQUEST_LIMIT'
	],
	[new TypeError('PRIVATE_TYPE_MARKER'), 'TYPE_ERROR'],
	[Object.assign(new Error('PRIVATE_MARKER'), { code: 'SQLITE_AUTH' }), 'SQLITE_AUTH'],
	[
		new Error('CAMPUS_RATE_LIMIT_FAILED', {
			cause: Object.assign(new Error('PRIVATE_MARKER'), { code: 'JWT_EXPIRED' })
		}),
		'DATABASE_AUTH'
	],
	[new Error('SQLITE_ERROR: no such table: auth_rate_limit'), 'AUTH_RATE_LIMIT_SCHEMA_MISSING'],
	[
		new Error('PRIVATE_QUERY_MARKER', {
			cause: Object.assign(new Error('SQLITE_UNKNOWN: SQLite error: no such table: quiz_email_contact'), {
				code: 'SQLITE_UNKNOWN'
			})
		}),
		'QUIZ_EMAIL_SCHEMA_MISSING'
	],
	[
		Object.assign(new Error('SQLITE_UNKNOWN: SQLite error: no such column: quiz_email_consent.suppressed_at'), {
			code: 'SQLITE_UNKNOWN'
		}),
		'QUIZ_EMAIL_SCHEMA_MISSING'
	],
	[new Error('CAMPUS_RATE_LIMIT_FAILED', { cause: new Error('PRIVATE_DRIVER_MARKER') }), 'AUTH_RATE_LIMIT'],
	[Object.assign(new Error('PRIVATE_NETWORK_MARKER'), { code: 'HRANA_CLOSED_ERROR' }), 'HRANA_CLOSED_ERROR'],
	[new APIError('FORBIDDEN', { message: 'PRIVATE_ORIGIN_MARKER' }), 'AUTH_FORBIDDEN'],
	[
		new APIError('INTERNAL_SERVER_ERROR', {
			code: 'FAILED_TO_GET_SESSION',
			message: 'PRIVATE_SESSION_MARKER'
		}),
		'AUTH_SESSION_HANDLER'
	]
])('classifies wrapped auth errors without logging their bodies', async (cause, reason) => {
	const logger = vi.spyOn(console, 'error').mockImplementation(() => {});
	vi.mocked(createTursoClient).mockReturnValue(client());
	await expect(
		withPrivateClient(async () => {
			throw cause;
		})
	).rejects.toMatchObject({ status: 503 });
	expect(logger).toHaveBeenCalledExactlyOnceWith(
		JSON.stringify({
			event: 'campus.private.unavailable',
			phase: 'operation',
			reason
		})
	);
	expect(JSON.stringify(logger.mock.calls)).not.toContain('PRIVATE_');
});

it.each([
	'SQLITE_ERROR: no such table: quiz_draft',
	'SQLITE_ERROR: no such table: main.quiz_run',
	'SQLITE_ERROR: SQLite error: no such table: quiz_draft',
	'SQLITE_ERROR: no such column: quiz_run.quiz_revision'
])('identifies missing quiz schema without exposing the query or driver details', async (message) => {
	const logger = vi.spyOn(console, 'error').mockImplementation(() => {});
	const current = client();
	vi.mocked(createTursoClient).mockReturnValue(current);
	const driver = Object.assign(new Error(message), { code: 'SQLITE_ERROR' });
	await expect(
		withPrivateClient(async () => {
			throw new Error('PRIVATE_QUERY_MARKER', { cause: driver });
		})
	).rejects.toMatchObject({
		status: 503,
		body: { message: 'L’espace quiz nécessite une mise à jour de la base de données.' }
	});
	expect(logger).toHaveBeenCalledExactlyOnceWith(
		JSON.stringify({
			event: 'campus.private.unavailable',
			phase: 'operation',
			reason: 'QUIZ_SCHEMA_MISSING'
		})
	);
	expect(current.close).toHaveBeenCalledTimes(1);
});

it.each([
	'SQLITE_ERROR: no such table: private_quiz_draft',
	'SQLITE_ERROR: no such table: quiz_draft_private',
	'SQLITE_ERROR: no such column: student.name',
	'SQLITE_ERROR: no such column: quiz_run.private_field'
])('keeps unrelated SQLite failures generic', async (message) => {
	const logger = vi.spyOn(console, 'error').mockImplementation(() => {});
	vi.mocked(createTursoClient).mockReturnValue(client());
	await expect(
		withPrivateClient(async () => {
			throw Object.assign(new Error(message), { code: 'SQLITE_ERROR' });
		})
	).rejects.toMatchObject({
		status: 503,
		body: { message: 'La connexion privée est temporairement indisponible.' }
	});
	expect(JSON.stringify(logger.mock.calls)).not.toContain(message);
});
