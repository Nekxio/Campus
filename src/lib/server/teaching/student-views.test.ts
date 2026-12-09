import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { eq, sql } from 'drizzle-orm';
import { createDatabase, type Database } from '../db/index.js';
import * as tables from '../db/schema.js';
import { seedPublicationFixtures } from '../db/testing/publication-fixtures.js';
import { listPublishedClasses, getPublishedModulePath } from './student-views.js';
import { getPublicClass, getPublicModule } from './publications.js';
import { decideAnnualYear, getAnnualData } from './annual.js';

let client: Client;
let db: Database;
let ids: Awaited<ReturnType<typeof seedPublicationFixtures>>;
beforeEach(async () => {
	client = createClient({ url: ':memory:' });
	db = createDatabase(client);
	await migrate(db, { migrationsFolder: './drizzle' });
	ids = await seedPublicationFixtures(db);
});
afterEach(() => client.close());

it('limits the daily publication index without changing older public links', async () => {
	expect(await listPublishedClasses(db, '2026-2027')).toHaveLength(1);
	expect(await listPublishedClasses(db, '2027-2028')).toEqual([]);
	expect(await listPublishedClasses(db)).toHaveLength(1);
	expect(await getPublishedModulePath(db, ids.publicationModule)).toBe('/modules/' + ids.publicationContext);
});

it('lists only classes with available public snapshots using a navigation allowlist', async () => {
	expect(await listPublishedClasses(db)).toEqual([
		{
			publicId: ids.currentClass,
			publicPath: '/classes/' + ids.currentClass,
			className: 'B2 Demo',
			academicYear: '2026-2027',
			moduleCount: 1,
			courses: [{ title: 'Application web · publication démo', publicPath: '/modules/' + ids.publicationContext }]
		}
	]);
	expect(await getPublishedModulePath(db, ids.module)).toBeNull();
	expect(await getPublishedModulePath(db, ids.publicationModule)).toBe('/modules/' + ids.publicationContext);
});

it('fails closed for an unpublished or malformed snapshot', async () => {
	await db
		.update(tables.modulePublications)
		.set({ unpublishedAt: new Date() })
		.where(eq(tables.modulePublications.contextId, ids.publicationContext));
	expect(await listPublishedClasses(db)).toEqual([]);
	expect(await getPublishedModulePath(db, ids.publicationModule)).toBeNull();
	await db
		.update(tables.modulePublications)
		.set({ unpublishedAt: null, snapshot: { version: 1 } as never })
		.where(eq(tables.modulePublications.contextId, ids.publicationContext));
	expect(await listPublishedClasses(db)).toEqual([]);
	expect(await getPublishedModulePath(db, ids.publicationModule)).toBeNull();
});

it('uses the public directory identity while keeping private module drafts out of navigation', async () => {
	await db
		.update(tables.modules)
		.set({ title: 'PRIVATE DRAFT', description: 'PRIVATE DESCRIPTION' })
		.where(eq(tables.modules.id, ids.publicationModule));
	await db
		.update(tables.classes)
		.set({ name: 'Updated class identity' })
		.where(eq(tables.classes.id, ids.currentClass));
	const links = await listPublishedClasses(db);
	expect(links[0].className).toBe('Updated class identity');
	expect(JSON.stringify(links)).not.toContain('PRIVATE');
});

it('omits a paused module and its class when no public module remains', async () => {
	await db.update(tables.modules).set({ pausedAt: new Date() }).where(eq(tables.modules.id, ids.publicationModule));
	expect(await listPublishedClasses(db)).toEqual([]);
	expect(await getPublishedModulePath(db, ids.publicationModule)).toBeNull();
});

it.each([1, 10, 50])('reads %s published classes in a bounded number of SQL round trips', async (size) => {
	const academicYear = '2030-2031';
	const classes = Array.from({ length: size }, (_, index) => ({
		classId: crypto.randomUUID(),
		moduleId: crypto.randomUUID(),
		contextId: crypto.randomUUID(),
		publicId: crypto.randomUUID(),
		className: `${index % 2 ? 'Zèbre' : 'Équipe'} ${size - index}`
	}));
	const [template] = await db
		.select()
		.from(tables.modulePublications)
		.where(eq(tables.modulePublications.contextId, ids.publicationContext));
	await db.insert(tables.classes).values(
		classes.map(({ classId, className }) => ({
			id: classId,
			name: className,
			academicYear
		}))
	);
	await db.insert(tables.modules).values(
		classes.map(({ moduleId }) => ({
			id: moduleId,
			title: 'Fictional published module'
		}))
	);
	await db.insert(tables.teachingContexts).values(
		classes.map(({ contextId, moduleId, classId, className }) => ({
			id: contextId,
			moduleId,
			classId,
			className,
			academicYear
		}))
	);
	await db.insert(tables.modulePublications).values(
		classes.map(({ contextId }) => ({
			contextId,
			sourceRevision: 1,
			snapshot: template.snapshot,
			publishedAt: template.publishedAt
		}))
	);
	await db.insert(tables.publicClassLinks).values(
		classes.map(({ publicId, classId }) => ({
			id: publicId,
			classId
		}))
	);
	await db.insert(tables.publicModuleLinks).values(
		classes.map(({ contextId, moduleId }) => ({
			id: contextId,
			contextId,
			moduleId,
			publishedContextId: contextId
		}))
	);
	const execute = vi.spyOn(client, 'execute');
	const list = await listPublishedClasses(db, academicYear);
	const roundTrips = execute.mock.calls.length;
	execute.mockRestore();
	expect(list).toEqual(
		classes
			.map(({ publicId, className, contextId }) => ({
				publicId,
				publicPath: '/classes/' + publicId,
				className,
				academicYear,
				moduleCount: 1,
				courses: [{ title: template.snapshot.title, publicPath: '/modules/' + contextId }]
			}))
			.sort((a, b) => a.className.localeCompare(b.className, 'fr'))
	);
	expect(roundTrips).toBe(4);
});

it('retains the directory and course links across continuation, until the snapshot is withdrawn', async () => {
	const nextAcademicYear = '2027-2028';
	const review = (await getAnnualData(db, ids.teacher, '2026-2027')).selected!;
	await decideAnnualYear(db, ids.teacher, {
		academicYear: review.academicYear,
		action: 'purge',
		requestId: crypto.randomUUID(),
		reviewToken: review.reviewToken,
		typedYear: review.academicYear,
		pdfsKept: true,
		nextAcademicYear,
		moduleChoices: [...new Set(review.contexts.map((context) => context.moduleId))].map((moduleId) => ({
			moduleId,
			decision: moduleId === ids.publicationModule ? 'continue' : 'pause'
		}))
	});
	expect(await listPublishedClasses(db, '2026-2027')).toEqual([]);
	expect(await listPublishedClasses(db, nextAcademicYear)).toEqual([
		{
			publicId: ids.currentClass,
			publicPath: '/classes/' + ids.currentClass,
			className: 'B2 Demo',
			academicYear: nextAcademicYear,
			moduleCount: 1,
			courses: [{ title: 'Application web · publication démo', publicPath: '/modules/' + ids.publicationContext }]
		}
	]);
	expect((await getPublicClass(db, ids.currentClass)).modules[0].contextId).toBe(ids.publicationContext);
	await db
		.update(tables.modulePublications)
		.set({ unpublishedAt: new Date() })
		.where(eq(tables.modulePublications.contextId, ids.publicationContext));
	expect(await listPublishedClasses(db, nextAcademicYear)).toHaveLength(1);
	const [active] = await db
		.select()
		.from(tables.publicModuleLinks)
		.where(eq(tables.publicModuleLinks.id, ids.publicationContext));
	expect(active.publishedContextId).not.toBe(ids.publicationContext);
	await db
		.update(tables.modulePublications)
		.set({ unpublishedAt: new Date() })
		.where(eq(tables.modulePublications.contextId, active.publishedContextId!));
	expect(await listPublishedClasses(db, nextAcademicYear)).toEqual([]);
});

it.each([false, true])(
	'fails closed on unreadable JSON without hiding a different valid snapshot (linked: %s)',
	async (linked) => {
		if (linked) {
			await db.insert(tables.publicModuleLinks).values({
				id: ids.oldContext,
				contextId: ids.oldContext,
				publishedContextId: ids.oldContext,
				moduleId: ids.module
			});
		}
		await db
			.update(tables.modulePublications)
			.set({ snapshot: sql`'{'` })
			.where(eq(tables.modulePublications.contextId, ids.oldContext));
		await db
			.update(tables.teachingContexts)
			.set({ archivedAt: null })
			.where(eq(tables.teachingContexts.id, ids.oldContext));
		expect(await listPublishedClasses(db)).toMatchObject([{ publicId: ids.currentClass, moduleCount: 1 }]);
		await expect(getPublicModule(db, ids.oldContext)).rejects.toMatchObject({ status: 404 });
	}
);
