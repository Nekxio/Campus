import { createClient, type Client } from '@libsql/client';
import { eq } from 'drizzle-orm';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createDatabase, type Database } from './index.js';
import { classes, modulePublications, publicModuleLinks, teachingContexts } from './schema.js';
import { seedPublicationFixtures } from './testing/publication-fixtures.js';
import { getPublicModule } from '../teaching/publications.js';

const migrations = readMigrationFiles({ migrationsFolder: './drizzle' });
let client: Client;
let db: Database;
let ids: Awaited<ReturnType<typeof seedPublicationFixtures>>;

beforeEach(async () => {
	client = createClient({ url: ':memory:' });
	db = createDatabase(client);
	await client.migrate(migrations.slice(0, 31).flatMap(({ sql }) => sql));
	ids = await seedPublicationFixtures(db);
});

afterEach(() => client.close());

const upgrade = () => client.migrate(migrations.slice(31).flatMap(({ sql }) => sql));

it('preserves a stable public link across years and allows links awaiting publication', async () => {
	const published = await getPublicModule(db, ids.publicationContext);
	const nextClass = crypto.randomUUID();
	const nextContext = crypto.randomUUID();
	await db.insert(classes).values({ id: nextClass, name: 'Next class', academicYear: '2027-2028' });
	await db.insert(teachingContexts).values({
		id: nextContext,
		moduleId: ids.publicationModule,
		classId: nextClass,
		className: 'Next class',
		academicYear: '2027-2028'
	});
	await db
		.update(publicModuleLinks)
		.set({ contextId: nextContext })
		.where(eq(publicModuleLinks.id, ids.publicationContext));
	const waitingLink = {
		id: ids.secondContext,
		moduleId: ids.secondModule,
		contextId: ids.secondContext,
		publishedContextId: null,
		enabled: false
	};
	await db.insert(publicModuleLinks).values(waitingLink);
	await upgrade();

	expect(await db.select().from(publicModuleLinks)).toEqual(
		expect.arrayContaining([
			waitingLink,
			{
				id: ids.publicationContext,
				moduleId: ids.publicationModule,
				contextId: nextContext,
				publishedContextId: ids.publicationContext,
				enabled: true
			}
		])
	);
	expect(await getPublicModule(db, ids.publicationContext)).toEqual({
		...published,
		classPath: '/classes/' + nextClass
	});
	expect((await client.execute('PRAGMA foreign_key_check')).rows).toEqual([]);
	for (const values of [{ contextId: ids.oldContext }, { publishedContextId: ids.oldContext }]) {
		await expect(
			db.update(publicModuleLinks).set(values).where(eq(publicModuleLinks.id, ids.publicationContext))
		).rejects.toMatchObject({ cause: { message: expect.stringMatching(/FOREIGN KEY constraint failed/i) } });
	}
});

it.each(['contextId', 'publishedContextId'] as const)(
	'refuses to serve or migrate a legacy link with a cross-module %s',
	async (field) => {
		const [publication] = await db
			.select()
			.from(modulePublications)
			.where(eq(modulePublications.contextId, ids.publicationContext));
		await db.insert(modulePublications).values({
			...publication,
			id: crypto.randomUUID(),
			contextId: ids.currentContext
		});
		await db
			.update(publicModuleLinks)
			.set({ [field]: ids.currentContext })
			.where(eq(publicModuleLinks.id, ids.publicationContext));
		const before = await db.select().from(publicModuleLinks);

		await expect(getPublicModule(db, ids.publicationContext)).rejects.toMatchObject({ status: 404 });
		await expect(upgrade()).rejects.toThrow(/public_module_link\.module_id/);
		expect(await db.select().from(publicModuleLinks)).toEqual(before);
	}
);
