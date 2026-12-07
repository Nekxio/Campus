import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createClient, type Client } from '@libsql/client';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';
import { createDatabase, createTursoClient } from '#lib/server/db/index.js';
import { user } from '#lib/server/db/schema.js';

const { origin } = vi.hoisted(() => ({ origin: 'https://campus.example.test' }));
vi.mock('$app/env/private', () => ({
	ORIGIN: origin,
	BETTER_AUTH_SECRET: 'fictional-isolated-runtime-settings-123456789',
	TURSO_DATABASE_URL: 'https://database.fixture.invalid',
	TURSO_AUTH_TOKEN: 'fictional-only'
}));
vi.mock('#lib/server/db/index.js', async (original) => ({
	...(await original<typeof import('#lib/server/db/index.js')>()),
	createTursoClient: vi.fn()
}));
import { POST } from './+server.js';
import { actions, load } from '../../../enseignant/compte/+page.server.js';

const teacher = {
	id: 'fictional-teacher',
	name: 'Fictional teacher',
	email: 'teacher@example.test',
	role: 'teacher' as const,
	createdAt: new Date('2026-10-12T08:00:00Z'),
	updatedAt: new Date('2026-10-12T08:00:00Z')
};
let databaseUrl: string;
let client: Client;
const connect = vi.mocked(createTursoClient);

const requestEvent = (request: Request, teacherId: string | null = teacher.id) =>
	({
		request,
		url: new URL(request.url),
		locals: teacherId
			? {
					user: { ...teacher, id: teacherId },
					session: { userId: teacherId, expiresAt: new Date(Date.now() + 60_000) }
				}
			: { user: null, session: null }
	}) as unknown as RequestEvent;

const jsonEvent = (
	value: unknown = { name: teacher.name },
	options: {
		authenticated?: boolean;
		origin?: string;
		fetchSite?: string;
		contentType?: string;
		teacherId?: string;
	} = {}
) =>
	requestEvent(
		new Request(origin + '/api/enseignant/compte', {
			method: 'POST',
			headers: {
				origin: options.origin ?? origin,
				'Sec-Fetch-Site': options.fetchSite ?? 'same-origin',
				'Content-Type': options.contentType ?? 'application/json'
			},
			body: JSON.stringify(value)
		}),
		options.authenticated === false ? null : options.teacherId
	);

const nativeEvent = (name: string, requestOrigin = origin, teacherId = teacher.id) => {
	const body = new FormData();
	body.set('name', name);
	return requestEvent(
		new Request(origin + '/enseignant/compte?/updateProfile', {
			method: 'POST',
			body,
			headers: { origin: requestOrigin }
		}),
		teacherId
	);
};

const postJson = (event: RequestEvent) => POST(event as Parameters<typeof POST>[0]);
const displayProfile = (event: RequestEvent) => load(event as Parameters<typeof load>[0]);
const storedTeacher = async () => {
	const [stored] = await createDatabase(client)
		.select({ id: user.id, name: user.name, email: user.email, role: user.role })
		.from(user);
	return stored;
};
const expectStoredName = async (name: string) => {
	expect(await storedTeacher()).toEqual({ id: teacher.id, name, email: teacher.email, role: teacher.role });
};
const unavailableConnection = () => {
	const closed = createClient({ url: databaseUrl });
	closed.close();
	connect.mockReturnValueOnce(closed);
};

beforeEach(async () => {
	const directory = await mkdtemp(join(tmpdir(), 'campus-teacher-account-'));
	databaseUrl = pathToFileURL(join(directory, 'fictional.db')).href;
	client = createClient({ url: databaseUrl });
	const db = createDatabase(client);
	await migrate(db, { migrationsFolder: './drizzle' });
	await db.insert(user).values(teacher);
	connect.mockReset().mockImplementation(() => createClient({ url: databaseUrl }));
});
afterEach(() => client?.close());

describe('teacher account', () => {
	it('saves a native profile command and renders the committed name in the same request', async () => {
		const incoming = nativeEvent('  Updated fictional teacher  ');
		const name = 'Updated fictional teacher';
		expect(await actions.updateProfile(incoming)).toMatchObject({ receipt: { name } });
		expect(await displayProfile(incoming)).toEqual({ name, email: teacher.email });
		await expectStoredName(name);
	});

	it('keeps the page private and exposes only profile display fields', async () => {
		await expect(
			Promise.resolve().then(() => displayProfile(jsonEvent({}, { authenticated: false })))
		).rejects.toMatchObject({ status: 303, location: '/connexion' });
		expect(await displayProfile(jsonEvent())).toEqual({ name: teacher.name, email: teacher.email });
	});

	it('rejects unauthorized and cross-origin writes before opening the database', async () => {
		const change = { name: 'Rejected fictional name' };
		expect((await postJson(jsonEvent(change, { authenticated: false }))).status).toBe(401);
		expect((await postJson(jsonEvent(change, { origin: 'https://other.example.test' }))).status).toBe(403);
		expect((await postJson(jsonEvent(change, { origin: 'null', fetchSite: 'cross-site' }))).status).toBe(403);
		expect((await postJson(jsonEvent(change, { fetchSite: 'cross-site' }))).status).toBe(403);
		expect((await postJson(jsonEvent(change, { contentType: 'text/plain' }))).status).toBe(415);
		expect(await actions.updateProfile(nativeEvent(change.name, 'https://other.example.test'))).toMatchObject({
			status: 403
		});
		expect(connect).not.toHaveBeenCalled();
		await expectStoredName(teacher.name);
	});

	it('rejects invalid names and extra identity fields', async () => {
		const blank = await postJson(jsonEvent({ name: '   ' }));
		expect(blank.status).toBe(422);
		expect(await blank.json()).toEqual({ fieldError: 'Indiquez votre nom et prénom.' });
		expect((await postJson(jsonEvent({ name: 'Valid', email: 'other@example.test' }))).status).toBe(422);
		expect(connect).not.toHaveBeenCalled();
	});

	it('bounds the request body before updating the account', async () => {
		const response = await postJson(jsonEvent({ name: 'A'.repeat(1500) }));
		expect(response.status).toBe(413);
		expect(connect).not.toHaveBeenCalled();
	});

	it.each([origin, 'null'])('persists same-origin JSON submitted with Origin: %s', async (requestOrigin) => {
		const incoming = jsonEvent({ name: '  Another fictional name  ' }, { origin: requestOrigin });
		const name = 'Another fictional name';
		const response = await postJson(incoming);
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ name });
		expect(await displayProfile(incoming)).toEqual({ name, email: teacher.email });
		await expectStoredName(name);
	});

	it('preserves the service error when the authenticated teacher no longer exists', async () => {
		const teacherId = 'missing-fictional-teacher';
		const incoming = jsonEvent({ name: 'Rejected fictional name' }, { teacherId });
		const response = await postJson(incoming);
		expect(response.status).toBe(404);
		expect(await response.json()).toEqual({ message: 'Profil enseignant introuvable.' });
		expect(await actions.updateProfile(nativeEvent('Rejected fictional name', origin, teacherId))).toMatchObject({
			status: 404,
			data: { message: 'Profil enseignant introuvable.' }
		});
		await expectStoredName(teacher.name);
	});

	it('reports an unavailable save without changing the displayed or stored profile', async () => {
		const incoming = jsonEvent({ name: 'Unconfirmed fictional name' });
		unavailableConnection();
		const response = await postJson(incoming);
		expect(response.status).toBe(503);
		expect(await response.json()).toEqual({ message: 'La connexion privée est temporairement indisponible.' });
		expect(await displayProfile(incoming)).toEqual({ name: teacher.name, email: teacher.email });
		const native = nativeEvent('Unconfirmed native name');
		unavailableConnection();
		expect(await actions.updateProfile(native)).toMatchObject({
			status: 503,
			data: {
				form: { data: { name: 'Unconfirmed native name' } },
				message: 'La connexion privée est temporairement indisponible.'
			}
		});
		expect(await displayProfile(native)).toEqual({ name: teacher.name, email: teacher.email });
		await expectStoredName(teacher.name);
	});
});
