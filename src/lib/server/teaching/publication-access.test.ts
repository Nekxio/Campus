import { beforeEach, describe, expect, it, vi } from 'vitest';
import { error, type RequestEvent } from '@sveltejs/kit';
import { publicationSnapshotSchema, type PublicModuleData } from '../../domain/publication.js';
vi.mock('cloudflare:workers', () => ({ env: { QUIZ_EMAIL_SCHOOL_DOMAINS: 'school.example,legacy.example' } }));
vi.mock('$app/env/private', () => ({
	TURSO_DATABASE_URL: '',
	TURSO_AUTH_TOKEN: '',
	ORIGIN: '',
	BETTER_AUTH_SECRET: ''
}));
vi.mock('./database.js', () => ({ withTeacherDatabase: vi.fn() }));
vi.mock('./public-database.js', () => ({ withPublicDatabase: vi.fn() }));
vi.mock('./publications.js', async (original) => ({
	...(await original<typeof import('./publications.js')>()),
	getPublicModulePage: vi.fn()
}));
import { getPublicModulePage } from './publications.js';
import { withTeacherDatabase } from './database.js';
import { withPublicDatabase } from './public-database.js';
import { POST } from '../../../routes/api/teaching/modules/[moduleId]/publication/+server.js';
import { load as moduleLoad } from '../../../routes/modules/[contextId]/+page.server.js';
import { load as classLoad } from '../../../routes/classes/[classId]/+page.server.js';
import { load as reviewLoad } from '../../../routes/enseignant/modules/[moduleId]/publication/+page.server.js';

const id = '00000000-0000-4000-8000-000000000001';
const origin = 'https://campus.example';
function event(authenticated = false, requestOrigin = origin, body = 'invalid json'): RequestEvent {
	return {
		request: new Request(origin + '/api/teaching/modules/' + id + '/publication', {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Origin: requestOrigin,
				Authorization: 'Bearer fictional-agent-key'
			},
			body
		}),
		url: new URL(origin),
		params: { moduleId: id, contextId: id, classId: id },
		setHeaders: vi.fn(),
		locals: authenticated
			? {
					user: { id: 'teacher', role: 'teacher' },
					session: { userId: 'teacher', expiresAt: new Date(Date.now() + 60000) },
					authUnavailable: false
				}
			: { user: null, session: null, authUnavailable: false }
	} as unknown as RequestEvent;
}
const published: PublicModuleData = {
	contextId: id,
	classPath: '/classes/' + id,
	publishedAt: '2026-10-26T12:00:00.000Z',
	snapshot: publicationSnapshotSchema.parse({
		version: 2,
		title: 'Public fixture',
		description: '',
		className: 'B3 Demo',
		academicYear: '2026-2027',
		objectives: [],
		resources: [],
		deadlines: [],
		recap: '',
		toDo: '',
		lessonNotes: []
	})
};
const database = { select: vi.fn(), transaction: vi.fn() };
beforeEach(() => {
	vi.clearAllMocks();
	vi.mocked(getPublicModulePage).mockResolvedValue({ published, classId: id });
});
describe('Publication route boundaries', () => {
	it('refuses anonymous and agent-key decisions before input decoding or DB access', async () => {
		expect((await POST(event())).status).toBe(401);
		expect(withTeacherDatabase).not.toHaveBeenCalled();
		expect(withPublicDatabase).not.toHaveBeenCalled();
	});
	it('refuses cross-origin and missing-origin decisions before database access', async () => {
		expect((await POST(event(true, 'https://other.example'))).status).toBe(403);
		expect((await POST(event(true, ''))).status).toBe(403);
		expect(withTeacherDatabase).not.toHaveBeenCalled();
	});
	it('requires explicit confirmation and refuses a submitted snapshot without a DB call', async () => {
		const body = {
			requestId: id,
			contextId: id,
			action: 'publish',
			expectedRevision: 0,
			moduleRevision: 1,
			contextRevision: 1,
			classRevision: 1,
			confirm: false,
			snapshot: { private: true }
		};
		const response = await POST(event(true, origin, JSON.stringify(body)));
		expect(response.status).toBe(422);
		expect(await response.json()).toHaveProperty('fields.confirm');
		expect(withTeacherDatabase).not.toHaveBeenCalled();
	});
	it('keeps the verification screen private even for a public module link', async () => {
		await expect(
			Promise.resolve().then(() => reviewLoad(event() as unknown as Parameters<typeof reviewLoad>[0]))
		).rejects.toMatchObject({ status: 303, location: '/connexion' });
		expect(withTeacherDatabase).not.toHaveBeenCalled();
	});
	it('loads both public routes without any teacher-session access and marks them uncached', async () => {
		vi.mocked(withPublicDatabase).mockResolvedValue({ published, classId: id });
		const moduleEvent = event();
		const classEvent = event();
		const quizEmail = { classId: id, enabled: false, domain: 'school.example' };
		expect(await moduleLoad(moduleEvent as unknown as Parameters<typeof moduleLoad>[0])).toEqual({
			...published,
			quizEmail
		});
		expect(moduleEvent.locals.publicClassId).toBe(id);
		const directory = {
			classId: id,
			className: 'B3 Demo',
			academicYear: '2026-2027',
			modules: [{ title: 'Public fixture' }]
		};
		vi.mocked(withPublicDatabase).mockResolvedValue(directory);
		expect(await classLoad(classEvent as unknown as Parameters<typeof classLoad>[0])).toEqual({
			...directory,
			quizEmail
		});
		expect(moduleEvent.setHeaders).toHaveBeenCalledWith({
			'Cache-Control': 'no-store',
			'X-Robots-Tag': 'noindex, nofollow'
		});
		expect(classEvent.setHeaders).toHaveBeenCalledWith({
			'Cache-Control': 'no-store',
			'X-Robots-Tag': 'noindex, nofollow'
		});
		expect(withTeacherDatabase).not.toHaveBeenCalled();
	});
	it('acquires evidence in one read and returns the public module DTO with signup availability', async () => {
		vi.mocked(withPublicDatabase).mockImplementation((operation) => operation(database));
		const request = event();
		request.locals.publicClassId = null;
		const result = await moduleLoad(request as unknown as Parameters<typeof moduleLoad>[0]);
		expect(result).toEqual({ ...published, quizEmail: { classId: id, enabled: false, domain: 'school.example' } });
		expect(database.transaction).not.toHaveBeenCalled();
		expect(getPublicModulePage).toHaveBeenCalledExactlyOnceWith(database, id);
		expect(request.locals.publicClassId).toBe(id);
		expect(result).not.toHaveProperty('publicClassId');
	});
	it.each([404, 503])('does not assign evidence when the read fails with %s', async (status) => {
		vi.mocked(withPublicDatabase).mockImplementation((operation) => operation(database));
		vi.mocked(getPublicModulePage).mockImplementation(async () => error(status, 'Unavailable'));
		const request = {
			...event(true),
			url: new URL(origin + '/modules/' + id + '?classId=' + id + '#B3')
		};
		request.locals.publicClassId = null;
		await expect(moduleLoad(request as unknown as Parameters<typeof moduleLoad>[0])).rejects.toMatchObject({
			status
		});
		expect(request.locals.publicClassId).toBeNull();
	});
	it('rejects malformed public identities before creating a database connection', async () => {
		const request = event();
		request.params.contextId = 'not-an-id';
		await expect(
			Promise.resolve().then(() => moduleLoad(request as unknown as Parameters<typeof moduleLoad>[0]))
		).rejects.toMatchObject({ status: 404 });
		expect(withPublicDatabase).not.toHaveBeenCalled();
	});
});
